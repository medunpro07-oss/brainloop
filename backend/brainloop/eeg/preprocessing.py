"""Offline EEG preprocessing and conservative signal-quality checks."""
from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

import numpy as np
from scipy import signal

from .types import FloatArray


@dataclass(frozen=True, slots=True)
class PreprocessConfig:
    bandpass_low_hz: float = 0.5
    bandpass_high_hz: float = 45.0
    notch_hz: float | None = 60.0
    filter_order: int = 4
    detrend: bool = True
    flat_std_uv: float = 0.2
    extreme_peak_to_peak_uv: float = 1500.0
    clipping_fraction: float = 0.02

    def validate(self, sfreq: float) -> None:
        nyquist = sfreq / 2
        if not 0 <= self.bandpass_low_hz < self.bandpass_high_hz < nyquist:
            raise ValueError(f"Bandpass must satisfy 0 <= low < high < Nyquist ({nyquist:g} Hz)")
        if self.notch_hz is not None and self.notch_hz not in (50, 60):
            raise ValueError("Notch must be 50, 60, or None")
        if self.notch_hz is not None and self.notch_hz >= nyquist:
            raise ValueError("Notch frequency must be below Nyquist")
        if self.filter_order < 1:
            raise ValueError("Filter order must be positive")

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


def preprocess(data: FloatArray, sfreq: float, config: PreprocessConfig | None = None) -> tuple[FloatArray, list[str]]:
    """Filter a complete recorded segment using zero-phase SOS filters.

    This deliberately offline, non-causal operation is suitable for recorded replay,
    not a claim of deployable real-time filtering. Notches above the low-pass cutoff
    are skipped and reported because they cannot affect the retained passband.
    """
    config = config or PreprocessConfig()
    config.validate(sfreq)
    data = np.asarray(data, dtype=np.float64)
    if data.ndim != 2 or not np.all(np.isfinite(data)):
        raise ValueError("Preprocessing requires a finite channels-by-samples array")
    notices: list[str] = []
    result = signal.detrend(data, axis=-1, type="linear") if config.detrend else data.copy()
    sos = signal.butter(
        config.filter_order,
        [config.bandpass_low_hz, config.bandpass_high_hz],
        btype="bandpass",
        fs=sfreq,
        output="sos",
    )
    result = signal.sosfiltfilt(sos, result, axis=-1)
    if config.notch_hz is not None:
        if config.notch_hz < config.bandpass_high_hz:
            b, a = signal.iirnotch(config.notch_hz, Q=30, fs=sfreq)
            result = signal.filtfilt(b, a, result, axis=-1)
        else:
            notices.append(
                f"{config.notch_hz:g} Hz notch skipped: outside the "
                f"{config.bandpass_low_hz:g}-{config.bandpass_high_hz:g} Hz analysis passband"
            )
    if not np.all(np.isfinite(result)):
        raise ValueError("Filtering produced non-finite values")
    return result, notices


def signal_quality(window: FloatArray, sfreq: float, config: PreprocessConfig | None = None) -> dict[str, Any]:
    """Flag possible quality problems without converting them into clinical labels."""
    config = config or PreprocessConfig()
    window = np.asarray(window, dtype=np.float64)
    channel_flags: list[dict[str, Any]] = []
    for channel in window:
        flags: list[str] = []
        std = float(np.std(channel))
        ptp = float(np.ptp(channel))
        if std < config.flat_std_uv:
            flags.append("flat_or_low_variance")
        if ptp > config.extreme_peak_to_peak_uv:
            flags.append("extreme_amplitude_possible_motion_or_electrode_artifact")
        if len(channel) > 8:
            rounded = np.round(channel, decimals=6)
            _, counts = np.unique(rounded, return_counts=True)
            if counts.max() / len(channel) >= config.clipping_fraction:
                flags.append("repeated_samples_possible_clipping_or_flatline")
        line_ratio = None
        if config.notch_hz is not None and len(channel) >= 16:
            freqs, psd = signal.welch(channel, fs=sfreq, nperseg=min(256, len(channel)))
            target = config.notch_hz
            if target < sfreq / 2:
                band = (freqs >= target - 1) & (freqs <= target + 1)
                neighbors = (freqs >= target - 8) & (freqs <= target + 8) & ~band
                denominator = float(np.median(psd[neighbors])) if np.any(neighbors) else 0.0
                line_ratio = float(np.max(psd[band]) / max(denominator, 1e-20)) if np.any(band) else 0.0
                if line_ratio > 20:
                    flags.append(f"high_{target:g}hz_line_noise_ratio")
        channel_flags.append({
            "flags": flags,
            "std_uv": std,
            "peak_to_peak_uv": ptp,
            "line_noise_ratio": line_ratio,
        })
    flagged = [index for index, item in enumerate(channel_flags) if item["flags"]]
    return {
        "status": "warning" if flagged else "ok",
        "flagged_channels": flagged,
        "channels": channel_flags,
        "message": "Quality flags are not seizure or artifact diagnoses.",
    }
