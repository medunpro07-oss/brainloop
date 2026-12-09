"""EEG ingestion, signal processing, features and dataset acquisition."""
from .types import EEGRecording, FeatureDataset
from .preprocessing import PreprocessConfig, preprocess, signal_quality
from .features import FeatureConfig, extract_recording_features, extract_window_features, feature_names, seizure_overlap, window_bounds
from .io import read_edf, read_csv_eeg, parse_chbmit_summary
from .synthetic import generate_synthetic_recording, synthetic_demo_recordings

__all__ = [
    "EEGRecording", "FeatureDataset", "PreprocessConfig", "FeatureConfig",
    "preprocess", "signal_quality", "extract_recording_features", "extract_window_features",
    "feature_names", "seizure_overlap", "window_bounds", "read_edf", "read_csv_eeg",
    "parse_chbmit_summary", "generate_synthetic_recording", "synthetic_demo_recordings",
]
