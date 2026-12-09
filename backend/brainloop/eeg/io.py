"""EDF, CSV and CHB-MIT annotation ingestion."""
from __future__ import annotations

import csv
import re
from pathlib import Path
from typing import Any

import numpy as np

from .types import EEGRecording


def resolve_channel_names(available: list[str], requested: list[str]) -> list[str]:
    """Map requested channel names onto EDF channel names actually present.

    CHB-MIT files rename duplicate bipolar pairs (e.g. the requested ``T8-P8``
    appears as ``T8-P8-0``/``T8-P8-1`` in MNE). Resolution rule: exact match
    first, otherwise the first available ``<requested>-N`` variant in file
    order (the canonical first occurrence among MNE's duplicate renames).
    Missing channels raise instead of silently changing layout — feature
    layout consistency across recordings depends on this.
    """
    resolved: list[str] = []
    missing: list[str] = []
    for name in requested:
        if name in available:
            resolved.append(name)
            continue
        variants = [candidate for candidate in available if candidate.startswith(f"{name}-")]
        if variants:
            resolved.append(variants[0])
        else:
            missing.append(name)
    if missing:
        raise ValueError(
            f"EDF channels not found (available: {available}): {missing}"
        )
    if len(set(resolved)) != len(resolved):
        raise ValueError(f"Channel resolution produced duplicates: {resolved}")
    return resolved


def read_edf(
    path: str | Path,
    recording_id: str | None = None,
    subject_id: str = "unknown",
    seizures: list[tuple[float, float]] | None = None,
    channels: list[str] | None = None,
    metadata: dict[str, Any] | None = None,
) -> EEGRecording:
    try:
        import mne
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError("EDF import requires MNE-Python; install project dependencies") from exc
    path = Path(path)
    raw = mne.io.read_raw_edf(path, preload=True, verbose="ERROR")
    selected = resolve_channel_names(list(raw.ch_names), channels) if channels else list(raw.ch_names)
    if not selected:
        raise ValueError("No EDF channels selected")
    raw.pick(selected)
    raw.load_data()
    info = dict(raw.info["chs"][0]) if raw.info["chs"] else {}
    combined = dict(metadata or {})
    combined.update({
        "edf_channel_metadata": [
            {"name": ch["ch_name"], "unit": str(ch.get("unit")), "calibration": float(ch.get("cal", 1.0))}
            for ch in raw.info["chs"]
        ],
        "edf_meas_date": str(raw.info.get("meas_date")),
        "original_first_channel_info": str(info),
    })
    # MNE exposes EDF physical samples in volts for EEG channels.
    data_uv = raw.get_data() * 1e6
    return EEGRecording(
        recording_id=recording_id or path.stem,
        subject_id=subject_id,
        data=data_uv,
        sfreq=float(raw.info["sfreq"]),
        channel_names=list(raw.ch_names),
        source="chbmit" if path.stem.lower().startswith("chb") else "edf_import",
        is_synthetic=False,
        seizures=seizures or [],
        start_time=str(raw.info.get("meas_date")) if raw.info.get("meas_date") else None,
        metadata=combined,
    )


def _sniff_delimiter(first_line: str) -> str:
    return ";" if first_line.count(";") > first_line.count(",") else ","


def read_csv_eeg(
    path: str | Path,
    recording_id: str | None = None,
    subject_id: str = "unknown",
    sfreq: float | None = None,
    time_column: str | None = None,
    channels: list[str] | None = None,
    units: str = "uV",
    seizures: list[tuple[float, float]] | None = None,
) -> EEGRecording:
    path = Path(path)
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        first_line = handle.readline()
        handle.seek(0)
        reader = csv.reader(handle, delimiter=_sniff_delimiter(first_line))
        try:
            header = next(reader)
        except StopIteration as exc:
            raise ValueError("CSV is empty") from exc
        header = [name.strip() for name in header]
        rows = [row for row in reader if row and any(cell.strip() for cell in row)]
    if len(rows) < 2:
        raise ValueError("CSV must contain a header and at least two samples")
    detected_time = time_column
    if detected_time is None and header and header[0].lower() in {"time", "timestamp", "time_s", "seconds", "t"}:
        detected_time = header[0]
    available = [name for name in header if name != detected_time]
    selected = channels or available
    missing = set(selected) - set(available)
    if missing:
        raise ValueError(f"CSV channels not found: {sorted(missing)}")
    indices = [header.index(name) for name in selected]
    try:
        data = np.asarray([[float(row[index]) for index in indices] for row in rows], dtype=np.float64).T
    except (ValueError, IndexError) as exc:
        raise ValueError("CSV contains missing or non-numeric EEG samples") from exc
    if units.lower() in {"v", "volt", "volts"}:
        data *= 1e6
    elif units.lower() not in {"uv", "µv", "microvolt", "microvolts"}:
        raise ValueError("CSV units must be uV or V; automatic unit guessing is unsafe")
    inferred_sfreq = sfreq
    if detected_time:
        index = header.index(detected_time)
        try:
            times = np.asarray([float(row[index]) for row in rows])
        except ValueError as exc:
            raise ValueError("Timestamp column must be numeric seconds") from exc
        differences = np.diff(times)
        if np.any(differences <= 0):
            raise ValueError("Timestamps must be strictly increasing")
        detected_sfreq = float(1.0 / np.median(differences))
        if inferred_sfreq is not None and not np.isclose(inferred_sfreq, detected_sfreq, rtol=0.02):
            raise ValueError(f"Provided sfreq {inferred_sfreq} disagrees with timestamp-derived {detected_sfreq:.3f}")
        inferred_sfreq = detected_sfreq
    if inferred_sfreq is None:
        raise ValueError("Provide sfreq or a numeric timestamp column")
    return EEGRecording(
        recording_id=recording_id or path.stem, subject_id=subject_id,
        data=data, sfreq=float(inferred_sfreq), channel_names=selected,
        source="csv_import", is_synthetic=False, seizures=seizures or [],
        metadata={"source_path": str(path), "units_input": units, "time_column": detected_time},
    )


def parse_chbmit_summary(text: str) -> dict[str, Any]:
    """Parse official CHB-MIT text annotations without inferring any labels."""
    sampling = re.search(r"Data Sampling Rate:\s*(\d+(?:\.\d+)?)\s*Hz", text, re.IGNORECASE)
    channels = re.findall(r"Channel\s+\d+:\s*(.+)", text)
    records: dict[str, dict[str, Any]] = {}
    current: dict[str, Any] | None = None
    for line in text.splitlines():
        file_match = re.match(r"\s*File Name:\s*(\S+\.edf)\s*$", line, re.IGNORECASE)
        if file_match:
            current = {"seizures": [], "start_clock": None, "end_clock": None}
            records[file_match.group(1)] = current
            continue
        if current is None:
            continue
        start_clock = re.match(r"\s*File Start Time:\s*(.+)", line)
        end_clock = re.match(r"\s*File End Time:\s*(.+)", line)
        start = re.match(r"\s*Seizure Start Time:\s*(\d+(?:\.\d+)?)\s*seconds", line, re.IGNORECASE)
        end = re.match(r"\s*Seizure End Time:\s*(\d+(?:\.\d+)?)\s*seconds", line, re.IGNORECASE)
        if start_clock:
            current["start_clock"] = start_clock.group(1).strip()
        elif end_clock:
            current["end_clock"] = end_clock.group(1).strip()
        elif start:
            current["_pending_start"] = float(start.group(1))
        elif end:
            if "_pending_start" not in current:
                raise ValueError("Seizure end encountered without a start")
            current["seizures"].append((current.pop("_pending_start"), float(end.group(1))))
    return {
        "sampling_frequency_hz": float(sampling.group(1)) if sampling else None,
        "channels": [name.strip() for name in channels],
        "records": records,
    }
