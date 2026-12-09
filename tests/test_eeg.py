from pathlib import Path

import numpy as np
import pytest

from brainloop.eeg.features import FeatureConfig, extract_recording_features, extract_window_features, seizure_overlap, window_bounds
from brainloop.eeg.io import parse_chbmit_summary, read_csv_eeg
from brainloop.eeg.preprocessing import PreprocessConfig, preprocess, signal_quality
from brainloop.eeg.synthetic import generate_synthetic_recording
from brainloop.eeg.types import EEGRecording, FeatureDataset


def small_recording(seed: int = 4) -> EEGRecording:
    return generate_synthetic_recording(duration=30, sfreq=128, seed=seed, events=[(10, 18)])


def test_synthetic_is_deterministic_and_visibly_labeled(tmp_path: Path):
    first = small_recording()
    second = small_recording()
    assert first.is_synthetic and first.source == "synthetic"
    assert first.metadata["clinical_data"] is False
    np.testing.assert_array_equal(first.data, second.data)
    path = first.save_npz(tmp_path / "recording.npz")
    restored = EEGRecording.load_npz(path)
    assert restored.is_synthetic
    assert restored.seizures == [(10.0, 18.0)]
    np.testing.assert_array_equal(restored.data, first.data)


def test_notch_and_bandpass_are_finite_and_configurable():
    sfreq = 256
    times = np.arange(sfreq * 4) / sfreq
    data = np.vstack([np.sin(2 * np.pi * 10 * times) + 0.5 * np.sin(2 * np.pi * 60 * times)])
    filtered, notices = preprocess(data, sfreq, PreprocessConfig(bandpass_high_hz=70, notch_hz=60))
    assert filtered.shape == data.shape
    assert np.isfinite(filtered).all()
    assert not notices
    with pytest.raises(ValueError, match="Notch"):
        preprocess(data, sfreq, PreprocessConfig(notch_hz=55))


def test_window_labels_and_features():
    recording = small_recording()
    config = FeatureConfig(window_seconds=2, stride_seconds=1)
    features = extract_recording_features(recording, feature_config=config)
    assert features.X.shape[0] == 29
    assert features.X.shape[1] == len(features.feature_names) == 8 * 18
    assert np.isfinite(features.X).all()
    positive_times = features.ends[features.y == 1]
    assert len(positive_times) >= 6
    assert seizure_overlap(9, 11, [(10, 18)]) == 0.5
    names, values = features.feature_names, extract_window_features(recording.data[:, :256], recording.sfreq, recording.channel_names)
    assert len(names) == len(values)
    assert any("relative_power_alpha" in name for name in names)
    assert features.quality[0]["status"] in {"ok", "warning"}


def test_feature_dataset_roundtrip(tmp_path: Path):
    dataset = extract_recording_features(small_recording(), feature_config=FeatureConfig(compute_quality=True))
    restored = FeatureDataset.load_npz(dataset.save_npz(tmp_path / "features.npz"))
    assert restored.feature_names == dataset.feature_names
    assert restored.quality[0]["status"] == dataset.quality[0]["status"]


def test_quality_flags_flat_channel_without_labeling_it():
    window = np.zeros((2, 256))
    window[1] = np.random.default_rng(1).normal(0, 5, 256)
    quality = signal_quality(window, 128)
    assert 0 in quality["flagged_channels"]
    assert "not seizure" in quality["message"]


def test_csv_sampling_detection_and_units(tmp_path: Path):
    path = tmp_path / "eeg.csv"
    path.write_text("time_s,C3-P3,C4-P4\n0,1,2\n0.01,2,3\n0.02,3,4\n0.03,4,5\n", encoding="utf-8")
    recording = read_csv_eeg(path, units="V")
    assert recording.sfreq == pytest.approx(100)
    assert recording.data[0, 0] == 1e6
    assert recording.channel_names == ["C3-P3", "C4-P4"]


def test_parse_chb_summary():
    summary = """Data Sampling Rate: 256 Hz\nChannel 1: FP1-F7\nFile Name: chb01_03.edf\nFile Start Time: 13:43:04\nFile End Time: 14:43:04\nNumber of Seizures in File: 1\nSeizure Start Time: 2996 seconds\nSeizure End Time: 3036 seconds\n"""
    parsed = parse_chbmit_summary(summary)
    assert parsed["sampling_frequency_hz"] == 256
    assert parsed["records"]["chb01_03.edf"]["seizures"] == [(2996.0, 3036.0)]
