"""Prepare a local input subset for the existing OpenRestor model template."""

import hashlib
import json
import re
import subprocess
import sys
import tarfile
from pathlib import Path, PurePosixPath

# Point this at the folder with the extracted sample or the full launcher's TAR files.
DATASET_ROOT = Path(__file__).resolve().parent
# The sample contains one Validation pair. The full dataset has all four splits.
SPLIT = "validation"
# Synthetic Simple uses this class. Multiple Blind ignores this setting.
DEGRADATION_CLASS = "noise"
# For Synthetic Simple Informed only, set this to True.
PROVIDE_DEGRADATION_CLASS = False


def input_row(row, expected_prefix):
    relative = PurePosixPath(row["audio_path"])
    if relative.parts[:-1] != expected_prefix or relative.suffix.lower() != ".wav":
        raise ValueError(f"Unexpected audio path: {relative}")
    clip_id = row["id"]
    if row["sample_rate_hz"] != 44100 or row["channels"] != 2 or row["duration_seconds"] != 30:
        raise ValueError(f"Unexpected audio format for {clip_id}")
    info = {
        "id": clip_id,
        "degraded_path": relative.as_posix(),
        "sample_rate": 44100,
        "channels": 2,
        "duration_seconds": 30,
    }
    if PROVIDE_DEGRADATION_CLASS and expected_prefix[0] == "simple":
        info["degradation_class"] = DEGRADATION_CLASS
    return info


def prepare(root, dataset):
    prefix = (dataset, SPLIT, DEGRADATION_CLASS) if dataset == "simple" else (dataset, SPLIT)
    local_dir = root.joinpath(*prefix)
    archives = sorted(local_dir.glob("part-*.tar"))
    output = root.joinpath("prepared", *prefix)
    records = []
    seen = set()

    def add_row(row):
        record = input_row(row, prefix)
        clip_id = record["id"]
        if clip_id in seen:
            raise ValueError(f"Duplicate clip ID: {clip_id}")
        seen.add(clip_id)
        records.append(record)
        return record

    if archives:
        audio_root = output / "inputs"
        for file in archives:
            with tarfile.open(file, "r:") as archive:
                with archive.extractfile("manifest.jsonl") as manifest:
                    rows = list(map(json.loads, manifest))
                for row in rows:
                    record = add_row(row)
                    member = archive.getmember(record["degraded_path"])
                    if not member.isfile() or member.size > 16 * 1024**2:
                        raise ValueError(f"Unexpected WAV entry: {member.name}")
                    destination = audio_root / record["degraded_path"]
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    with archive.extractfile(member) as source:
                        wav = source.read()
                    if hashlib.sha256(wav).hexdigest() != row["sha256"]:
                        raise ValueError(f"Invalid WAV checksum: {member.name}")
                    partial = destination.with_suffix(".partial")
                    partial.write_bytes(wav)
                    partial.replace(destination)
    else:
        audio_root = root
        if (root / "manifest.jsonl").is_file():
            with (root / "manifest.jsonl").open(encoding="utf-8") as manifest:
                for line in manifest:
                    row = json.loads(line)
                    if PurePosixPath(row["audio_path"]).parts[:-1] == prefix:
                        record = add_row(row)
                        if not (root / record["degraded_path"]).is_file():
                            raise FileNotFoundError(record["degraded_path"])

    if not records:
        raise ValueError(f"No input audio found in {local_dir}. Check DATASET_ROOT, SPLIT and DEGRADATION_CLASS.")
    output.mkdir(parents=True, exist_ok=True)
    manifest = output / "index.jsonl"
    temporary = output / "index.jsonl.partial"
    temporary.write_text("".join(json.dumps(row) + "\n" for row in records), encoding="utf-8")
    temporary.replace(manifest)
    return manifest, audio_root, output, len(records)


def main():
    import argparse
    import os

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--template", type=Path, help="Run inference in this template checkout after preparing the subset.")
    options = parser.parse_args()
    if SPLIT not in {"train", "validation", "test", "evaluation"} or not re.fullmatch(r"[a-z0-9_]+", DEGRADATION_CLASS):
        parser.error("Invalid split or degradation class in configuration.")
    root = DATASET_ROOT.expanduser().resolve()
    datasets = [key for key in ("simple", "multiple-blind") if (root / key).is_dir()]
    if len(datasets) != 1:
        parser.error("DATASET_ROOT must point to one extracted synthetic sample or one synthetic dataset folder.")
    manifest, audio_root, output, count = prepare(root, datasets[0])
    print(f"Prepared {count} input(s). Manifest: {manifest}", flush=True)
    if options.template:
        template = options.template.resolve()
        subprocess.run(
            [sys.executable, str(template / "run_inference.py")], cwd=template,
            env={
                **os.environ,
                "OPENRESTOR_INPUT_MANIFEST": str(manifest),
                "OPENRESTOR_INPUT_ROOT": str(audio_root),
                "OPENRESTOR_OUTPUT_ROOT": str(output / "restored"),
                "OPENRESTOR_OUTPUT_MANIFEST": str(output / "restoration_outputs.jsonl"),
            },
            check=True,
        )


if __name__ == "__main__":
    main()
