"""Selective, integrity-checked CHB-MIT acquisition and preparation."""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
from typing import Any, Iterable
from urllib.request import Request, urlopen

from .io import parse_chbmit_summary, read_edf
from .types import EEGRecording

CHBMIT_BASE_URL = "https://physionet.org/files/chbmit/1.0.0"
CHBMIT_DOI = "10.13026/C2K01R"
CHBMIT_LICENSE = "Open Data Commons Attribution License v1.0 (ODC-By 1.0)"
CHBMIT_CITATION = "Guttag, J. (2010). CHB-MIT Scalp EEG Database (version 1.0.0). PhysioNet. https://doi.org/10.13026/C2K01R"
DEFAULT_RECORDS = ("chb01/chb01_01.edf", "chb01/chb01_03.edf", "chb02/chb02_01.edf", "chb02/chb02_16.edf")
COMMON_BIPOLAR_CHANNELS = [
    "FP1-F7", "F7-T7", "T7-P7", "P7-O1", "FP1-F3", "F3-C3", "C3-P3", "P3-O1",
    "FP2-F4", "F4-C4", "C4-P4", "P4-O2", "FP2-F8", "F8-T8", "T8-P8", "P8-O2", "FZ-CZ", "CZ-PZ",
]


def sha256_file(path: str | Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _safe_relative(relative: str) -> Path:
    if "\\" in relative or relative.startswith("/") or ".." in Path(relative).parts:
        raise ValueError("Unsafe dataset path")
    if not re.fullmatch(r"chb\d{2}/chb\d{2}(?:-summary\.txt|_\d+\+?\.edf)", relative):
        raise ValueError(f"Unsupported CHB-MIT relative path: {relative}")
    return Path(relative)


def _download(url: str, destination: Path, timeout: int = 60) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    partial = destination.with_suffix(destination.suffix + ".part")
    request = Request(url, headers={"User-Agent": "BrainLoop-Research-Prototype/0.1"})
    try:
        with urlopen(request, timeout=timeout) as response, partial.open("wb") as output:
            while block := response.read(1024 * 1024):
                output.write(block)
        partial.replace(destination)
    except Exception:
        partial.unlink(missing_ok=True)
        raise


def parse_sha256sums(text: str) -> dict[str, str]:
    result: dict[str, str] = {}
    for line in text.splitlines():
        match = re.match(r"^([0-9a-f]{64})\s+(.+)$", line.strip())
        if match:
            result[match.group(2)] = match.group(1)
    return result


def acquire_chbmit_subset(
    output_dir: str | Path,
    records: Iterable[str] = DEFAULT_RECORDS,
    timeout: int = 60,
) -> dict[str, Any]:
    """Download only requested records plus summaries/checksums; never recurse."""
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    selected = sorted(set(records))
    for record in selected:
        _safe_relative(record)
    subjects = sorted({record.split("/")[0] for record in selected})
    required = ["SHA256SUMS.txt", *(f"{subject}/{subject}-summary.txt" for subject in subjects), *selected]
    for relative in required:
        if relative != "SHA256SUMS.txt":
            _safe_relative(relative)
        destination = output_dir / relative
        if not destination.exists():
            _download(f"{CHBMIT_BASE_URL}/{relative}", destination, timeout=timeout)
    checksums = parse_sha256sums((output_dir / "SHA256SUMS.txt").read_text(encoding="utf-8"))
    entries: list[dict[str, Any]] = []
    for relative in required:
        path = output_dir / relative
        actual = sha256_file(path)
        expected = checksums.get(relative)
        if expected and actual != expected:
            raise ValueError(f"SHA-256 mismatch for {relative}: expected {expected}, got {actual}")
        entry: dict[str, Any] = {
            "relative_path": relative,
            "source_url": f"{CHBMIT_BASE_URL}/{relative}",
            "bytes": path.stat().st_size,
            "sha256_actual": actual,
            "sha256_expected": expected,
            "integrity_verified": expected == actual if expected else False,
        }
        if relative.endswith(".edf"):
            subject, filename = relative.split("/")
            summary = parse_chbmit_summary((output_dir / subject / f"{subject}-summary.txt").read_text(encoding="utf-8"))
            annotation = summary["records"].get(filename)
            if annotation is None:
                raise ValueError(f"No official summary annotation found for {relative}")
            entry.update({
                "recording_id": Path(filename).stem,
                "subject_id": subject,
                "seizures": annotation["seizures"],
                "file_start_clock": annotation["start_clock"],
                "file_end_clock": annotation["end_clock"],
                "summary_sampling_frequency_hz": summary["sampling_frequency_hz"],
            })
        entries.append(entry)
    manifest = {
        "dataset": "CHB-MIT Scalp EEG Database",
        "version": "1.0.0",
        "doi": CHBMIT_DOI,
        "source": "https://physionet.org/content/chbmit/1.0.0/",
        "license": CHBMIT_LICENSE,
        "license_url": "https://physionet.org/content/chbmit/view-license/1.0.0/",
        "citation": CHBMIT_CITATION,
        "acquired_at": datetime.now(timezone.utc).isoformat(),
        "scope": "Selectively downloaded records only; not the complete 42.6 GB database.",
        "files": entries,
    }
    (output_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def prepare_recording(output_dir: str | Path, recording_id: str, channels: list[str] | None = None) -> EEGRecording:
    output_dir = Path(output_dir)
    manifest = json.loads((output_dir / "manifest.json").read_text(encoding="utf-8"))
    entry = next((item for item in manifest["files"] if item.get("recording_id") == recording_id), None)
    if entry is None:
        raise KeyError(f"Recording {recording_id!r} is not present in the local manifest")
    path = output_dir / entry["relative_path"]
    if sha256_file(path) != entry["sha256_actual"]:
        raise ValueError(f"Local recording integrity check failed for {recording_id}")
    return read_edf(
        path, recording_id=recording_id, subject_id=entry["subject_id"],
        seizures=[tuple(interval) for interval in entry["seizures"]],
        channels=channels or COMMON_BIPOLAR_CHANNELS,
        metadata={"provenance": {"doi": CHBMIT_DOI, "source_url": entry["source_url"], "sha256": entry["sha256_actual"], "license": CHBMIT_LICENSE}},
    )
