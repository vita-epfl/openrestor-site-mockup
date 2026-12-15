#!/usr/bin/env python3
"""Build attributed, fixed Test listening previews for the synthetic mockup."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
from http.client import IncompleteRead
import json
from pathlib import Path
import re
import subprocess
import tarfile
from time import sleep
from urllib.error import URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
RELEASE = "splits-2026-12-14-v1"
BASE = f"https://datasets.epfl.ch/openrestor/releases/synthetic/{RELEASE}/"
ARCHIVES = {
    "simple-noise": "simple/test/noise/part-0001.tar",
    "multiple-blind": "multiple-blind/test/part-0001.tar",
}
VARIANTS = {
    "simple-noise": {"harmonia": "afwtdn", "harmonia-old": "afftdn=nr=8", "sonic": "afftdn=nr=18",
                     "bloom": "afftdn=nr=40", "lp": "lowpass=f=4000"},
    "multiple-blind": {"bloom-multi": "afftdn=nr=18", "wavecraft-demo": "afwtdn"},
}
WAV_BYTES = 5_292_044


def read_range(url, start, size):
    end = start + size - 1
    with urlopen(Request(url, headers={"Range": f"bytes={start}-{end}"}), timeout=40) as response:
        if response.status != 206 or not response.headers["Content-Range"].startswith(f"bytes {start}-{end}/"):
            raise ValueError(f"Unexpected DASH response for byte range {start}–{end}")
        data = response.read(size + 1)
    if len(data) != size:
        raise ValueError("The DASH byte range was incomplete.")
    return data


def public_manifest(url):
    info = tarfile.TarInfo.frombuf(read_range(url, 0, 512), "utf-8", "strict")
    if info.name != "manifest.jsonl":
        raise ValueError("Expected the manifest at the start of the TAR.")
    data = read_range(url, 512, info.size)
    return [json.loads(line) for line in data.splitlines()], 512 + (info.size + 511) // 512 * 512


def degraded_wav(url, entry, offset):
    member = read_range(url, offset, 512 + WAV_BYTES)
    info = tarfile.TarInfo.frombuf(member[:512], "utf-8", "strict")
    if info.name != entry["audio_path"] or info.size != WAV_BYTES or not info.isfile():
        raise ValueError(f"Unexpected Test TAR member: {info.name}")
    data = member[512:]
    if hashlib.sha256(data).hexdigest() != entry["sha256"]:
        raise ValueError(f"Invalid Test WAV checksum: {info.name}")
    return data


def encode(data, path, filters=None):
    command = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", "pipe:0"]
    if filters:
        command += ["-af", filters]
    codec = ["-c:a", "libopus", "-b:a", "80k", "-f", "opus"] if path.suffix == ".opus" else [
        "-c:a", "libmp3lame", "-b:a", "160k", "-f", "mp3",
    ]
    temporary = path.with_suffix(".partial")
    subprocess.run([*command, "-map_metadata", "-1", "-threads", "1", *codec, str(temporary)],
                   input=data, check=True)
    temporary.replace(path)


def fetch(operation, *args):
    for attempt in range(4):
        try:
            return operation(*args)
        except (URLError, TimeoutError, IncompleteRead):
            if attempt == 3:
                raise
            sleep(2 ** attempt)


def complete_sonicflow():
    """Add attributed pairs for the same ten excerpts in every Simple class."""
    catalog_path = ROOT / "designs" / "test-listening-data.js"
    prefix = "window.OR_TEST_LISTENING = "
    catalog = json.loads(catalog_path.read_text().removeprefix(prefix).strip().removesuffix(";"))
    if catalog["release"] != RELEASE:
        raise ValueError("The existing listening selection uses a different dataset release.")
    credits = catalog["sets"]["simple-noise"]
    if len(credits) != 10 or any("/licenses/by/" not in r["license_url"] or not r["source_url"] for r in credits):
        raise ValueError("The fixed Test selection needs ten attributed CC BY excerpts.")
    archives = set(re.findall(r"simple/test/([a-z0-9_]+)/part-0001\.tar", (ROOT / "downloads" / "archives.html").read_text()))
    if len(archives) != 19 or "noise" not in archives:
        raise ValueError("Expected the 19 published Synthetic Simple Test archives.")
    variant = VARIANTS["simple-noise"]["sonic"]
    stride = 512 + (WAV_BYTES + 511) // 512 * 512

    def render_class(degradation):
        url = BASE + f"simple/test/{degradation}/part-0001.tar"
        manifest, first = fetch(public_manifest, url)
        items = {row["id"]: (row, first + index * stride) for index, row in enumerate(manifest)}
        dataset = "simple-" + degradation
        directory = ROOT / "audio" / "model-cards" / dataset
        directory.mkdir(parents=True, exist_ok=True)

        rows = []
        for credit in credits:
            item_id = credit["id"]
            entry, offset = items[item_id]
            source = directory / f"{item_id}-degraded.opus"
            restored = directory / f"{item_id}-sonic.opus"
            if not (source.is_file() and restored.is_file()):
                data = fetch(degraded_wav, url, entry, offset)
                encode(data, source)
                encode(data, restored, variant)
            print(f"Ready {dataset}/{item_id}", flush=True)
            rows.append({**credit, "inputSha256": entry["sha256"]})
        return dataset, rows

    with ThreadPoolExecutor(max_workers=6) as workers:
        catalog["sets"].update(workers.map(render_class, sorted(archives - {"noise"})))
    catalog_path.write_text(prefix + json.dumps(catalog, ensure_ascii=False, indent=2) + ";\n", encoding="utf8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("attribution", nargs="?", type=Path, help="JSON list of Test IDs and source credits")
    parser.add_argument("--complete-sonicflow", action="store_true",
                        help="Extend the existing CC BY listening selection across all Simple classes")
    args = parser.parse_args()
    if args.complete_sonicflow:
        complete_sonicflow()
        return
    if not args.attribution:
        parser.error("Supply the attribution JSON or use --complete-sonicflow.")
    credits = json.loads(args.attribution.read_text())
    candidates = [r for r in sorted(credits, key=lambda r: r["id"])
                  if "/licenses/by/" in (r["license_url"] or "") and r["source_url"]]
    unique_artists = {r["artist"]: r for r in reversed(candidates)}
    unique = sorted(unique_artists.values(), key=lambda r: r["id"])
    selected = (unique + [r for r in candidates if r not in unique])[:10]
    if len(selected) != 10:
        raise ValueError("Ten Test excerpts with attribution and a CC BY license are required.")
    catalog = {"release": RELEASE, "sets": {}}
    for dataset, archive in ARCHIVES.items():
        url = BASE + archive
        manifest, first = public_manifest(url)
        size_with_header = 512 + (WAV_BYTES + 511) // 512 * 512
        items = {row["id"]: (row, first + index * size_with_header) for index, row in enumerate(manifest)}
        directory = ROOT / "audio" / "model-cards" / dataset
        directory.mkdir(parents=True, exist_ok=True)

        def make_clip(credit):
            item_id = credit["id"]
            entry, offset = items[item_id]
            data = degraded_wav(url, entry, offset)
            encode(data, directory / f"{item_id}-degraded.mp3")
            for version, filters in VARIANTS[dataset].items():
                encode(data, directory / f"{item_id}-{version}.mp3", filters)
            print(f"Verified and encoded {dataset}/{item_id}", flush=True)
            return {**credit, "inputSha256": entry["sha256"]}

        with ThreadPoolExecutor(max_workers=4) as workers:
            catalog["sets"][dataset] = list(workers.map(make_clip, selected))
    (ROOT / "designs" / "test-listening-data.js").write_text(
        "window.OR_TEST_LISTENING = " + json.dumps(catalog, ensure_ascii=False, indent=2) + ";\n",
        encoding="utf8",
    )


if __name__ == "__main__":
    main()
