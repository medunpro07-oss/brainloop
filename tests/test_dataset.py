from pathlib import Path

import pytest

from brainloop.eeg.dataset import _safe_relative, parse_sha256sums, sha256_file
from brainloop.eeg.io import resolve_channel_names


def test_sha256_manifest_helpers(tmp_path: Path):
    path = tmp_path / "sample.txt"
    path.write_bytes(b"brainloop")
    assert sha256_file(path) == "4f55dfd0f7a4282f26e7fc18408ac9da2620b0adbfbb41111bbee9616409be06"


def test_checksum_parser_and_safe_paths():
    parsed = parse_sha256sums("a" * 64 + " chb01/chb01_01.edf\n")
    assert parsed["chb01/chb01_01.edf"] == "a" * 64
    assert _safe_relative("chb01/chb01_01.edf").as_posix() == "chb01/chb01_01.edf"
    assert _safe_relative("chb01/chb01-summary.txt").as_posix() == "chb01/chb01-summary.txt"
    with pytest.raises(ValueError):
        _safe_relative("../secret")
    with pytest.raises(ValueError):
        _safe_relative("chb01/chb01_01.edf.seizures")


def test_resolve_channel_names_handles_mne_duplicate_renames():
    # Real CHB-MIT chb01/chb02 EDFs: requested T8-P8 exists only as T8-P8-0/-1.
    available = ["FP1-F7", "T8-P8-0", "P8-O2", "T8-P8-1"]
    assert resolve_channel_names(available, ["FP1-F7", "T8-P8", "P8-O2"]) == ["FP1-F7", "T8-P8-0", "P8-O2"]
    with pytest.raises(ValueError, match="not found"):
        resolve_channel_names(available, ["ZZ9-XX"])
