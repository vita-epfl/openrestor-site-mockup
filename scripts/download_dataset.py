"""Download an OpenRestor dataset from a verified archive manifest."""

import argparse
import hashlib
import json
import re
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit
from urllib.request import urlopen

SPLITS = ("train", "validation", "test", "evaluation")
BASE = "https://datasets.epfl.ch/openrestor/releases/synthetic/"
CHUNK_SIZE = 4 * 1024**2


def file_digest(path):
    with path.open("rb") as stream:
        digest = hashlib.sha256()
        for chunk in iter(lambda: stream.read(CHUNK_SIZE), b""):
            digest.update(chunk)
        return digest.hexdigest()


def validate_archive(row, dataset):
    path = PurePosixPath(row["key"])
    kind, split = row["kind"], row["split"]
    expected_parts = (kind, split, row["class"]) if kind == "simple" else (kind, split)
    version = "working-2026-12-11-v1" if split in ("train", "validation") else "splits-2026-12-14-v1"
    if (
        kind not in ("clean", dataset)
        or split not in SPLITS
        or (kind == "clean" and split == "test")
        or path.parts[:-1] != expected_parts
        or not re.fullmatch(r"[a-z0-9_]+", row["class"] or "none")
        or not re.fullmatch(r"part-[0-9]+\.tar", path.name)
        or row["public_url"] != BASE + version + "/" + path.as_posix()
        or not re.fullmatch(r"[a-f0-9]{64}", row["sha256"])
        or row["bytes"] <= 0
    ):
        raise ValueError(f"Unexpected archive record: {row['key']}")
    return path


def download(row, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        if target.stat().st_size == row["bytes"] and file_digest(target) == row["sha256"]:
            return "already verified"
        raise ValueError(f"Existing file differs. Move or remove it before retrying: {target}")
    partial = target.with_suffix(".tar.partial")
    digest = hashlib.sha256()
    size = 0
    try:
        with urlopen(row["public_url"], timeout=90) as response, partial.open("wb") as stream:
            if urlsplit(response.geturl()).netloc != "datasets.epfl.ch":
                raise ValueError("Unexpected download host")
            for chunk in iter(lambda: response.read(CHUNK_SIZE), b""):
                size += len(chunk)
                if size > row["bytes"]:
                    raise ValueError(f"Archive exceeds the expected size: {target}")
                digest.update(chunk)
                stream.write(chunk)
        if size != row["bytes"] or digest.hexdigest() != row["sha256"]:
            raise ValueError(f"Archive size or SHA-256 differs: {target}")
        partial.replace(target)
    finally:
        partial.unlink(missing_ok=True)
    return "downloaded and verified"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=SPLITS, help="Download only this split.")
    parser.add_argument("--output", type=Path, help="Destination for the downloaded TAR archives.")
    args = parser.parse_args()
    source = Path(__file__).resolve().parent
    manifest = json.loads((source / "archives.json").read_text(encoding="utf-8"))
    dataset = manifest["dataset"]
    if dataset not in ("simple", "multiple-blind"):
        raise ValueError("Unexpected dataset in archive manifest")
    output = args.output or source / manifest["name"]
    items = [(row, validate_archive(row, dataset)) for row in manifest["archives"]]
    if len(items) != len({path for _, path in items}):
        raise ValueError("Duplicate archive paths")
    if args.split:
        items = [(row, path) for row, path in items if row["split"] == args.split]
    total_bytes = sum(row["bytes"] for row, _ in items)
    print(f"{len(items)} archives, {total_bytes / 1e9:,.2f} GB. Destination: {output}", flush=True)
    for index, (row, path) in enumerate(items, 1):
        result = download(row, output / path)
        print(f"[{index}/{len(items)}] {path}: {result}", flush=True)


if __name__ == "__main__":
    main()
