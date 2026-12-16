import ast
import hashlib
import io
import json
import math
import re
import wave
from pathlib import Path
from zipfile import BadZipFile, ZipFile

import soundfile as sf


ROOT = Path(__file__).resolve().parents[1]
TRACKS = {
    "simple-informed": "Synthetic Simple Informed",
    "simple-blind": "Synthetic Simple Blind",
    "multiple-blind": "Synthetic Multiple Blind",
}
MAX_ZIP = 805_000_000
MAX_JSON = 32 * 1024**2
RECEIPT = "submission_manifest.json"
RATE = 44100
FRAMES = 30 * RATE


def assignment(filename):
    source = (ROOT / "designs" / filename).read_text()
    return json.loads(source.split("=", 1)[1].strip().removesuffix(";"))


def class_labels():
    core = (ROOT / "designs/core.js").read_text()
    return dict(zip(*(
        ast.literal_eval(re.search(rf"const {name} = (\[[\s\S]*?\]);", core)[1])
        for name in ("CLASS_IDS", "CLASSES")
    ), strict=True))


RELEASE = assignment("submission-release.js")
TEST = set(RELEASE["test"])
EVALUATION = set(RELEASE["evaluation"])
CATALOG = assignment("test-listening-data.js")["sets"]
CLASSES = class_labels()
METRICS = set(re.findall(r"\bmetric\('([a-z0-9_]+)'", (ROOT / "designs/evaluation-metrics.js").read_text()))


def json_object(raw):
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("Expected a JSON object.")
    return data


def wav_bytes(frames):
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setparams((2, 2, RATE, 0, "NONE", "not compressed"))
        wav.writeframes(frames)
    return output.getvalue()


def evaluation(report):
    rows = report.get("items")
    if not isinstance(rows, list) or not rows or any(not isinstance(row, dict) for row in rows):
        raise ValueError("The Evaluation report must contain scored Evaluation IDs.")
    ids = [row.get("id") for row in rows]
    if (any(not isinstance(item, str) or item not in EVALUATION for item in ids)
            or len(set(ids)) != len(ids) or report.get("scored_count") != len(ids)
            or (len(ids) != len(EVALUATION) and report.get("pilot") is not True)):
        raise ValueError(f"Invalid Evaluation coverage: {len(ids)} of {len(EVALUATION)} official IDs.")
    distributional = report.get("distributional")
    distributional = distributional if isinstance(distributional, dict) else {}
    summary = next((block for block in (report.get("mean"), report.get("overall"), report.get("metrics"), report)
                    if isinstance(block, dict) and METRICS.intersection(block)), {})
    values = {}
    for key in METRICS:
        raw = summary.get(key, distributional.get(key))
        value = raw.get("restored") if isinstance(raw, dict) else raw
        if type(value) in (int, float) and math.isfinite(value):
            values[key] = value
    if not values:
        raise ValueError("The report contains no supported finite metrics for restored audio.")
    return dict(values=values, distributional=list(distributional), count=len(ids), expected=len(EVALUATION),
                pilot=report.get("pilot") is True or len(ids) != len(EVALUATION),
                release=RELEASE["dataRelease"], pack=str(report.get("metric_pack", "")))


def check_upload(stream, report):
    track, scope = report.get("track"), report.get("degradation_class")
    if report.get("schema_version") not in (1, 2) or report.get("split") != "evaluation":
        raise ValueError("Expected an Evaluation metrics report with a supported schema version.")
    if not isinstance(track, str) or track not in TRACKS:
        raise ValueError("Unsupported submission track.")
    if (track.startswith("simple-") and (not isinstance(scope, str) or scope not in CLASSES)
            or track == "multiple-blind" and scope is not None):
        raise ValueError("Invalid degradation class for the detected track.")
    if report.get("data_release") != RELEASE["dataRelease"]:
        raise ValueError("Unsupported dataset release.")
    for field, length in (("run_id", 32), ("model_sha256", 64), ("test_zip_sha256", 64)):
        if not isinstance(report.get(field), str) or not re.fullmatch(rf"[a-f0-9]{{{length}}}", report[field]):
            raise ValueError(f"Invalid {field} in the Evaluation report.")
    summary = evaluation(report)
    digest = hashlib.sha256()
    while chunk := stream.read(1024**2):
        digest.update(chunk)
    if digest.hexdigest() != report["test_zip_sha256"]:
        raise ValueError("The Test ZIP SHA-256 does not match the Evaluation JSON.")
    dataset = f"simple-{scope}" if scope else track
    ids = {entry["id"] for entry in CATALOG[dataset]}
    previews = {}
    with ZipFile(stream) as archive:
        expected = {item + ".wav" for item in TEST} | {RECEIPT}
        if len(archive.infolist()) != len(expected) or set(archive.namelist()) != expected:
            raise ValueError("The Test ZIP must contain exactly one WAV per official Test ID and the run manifest.")
        info = archive.getinfo(RECEIPT)
        if not 0 < info.file_size <= 16384:
            raise ValueError("Invalid Test ZIP manifest size.")
        receipt = json_object(archive.read(info))
        if receipt.get("schema_version") != 1 or receipt.get("split") != "test":
            raise ValueError("Expected a schema version 1 Test ZIP manifest.")
        for key in ("track", "degradation_class", "data_release", "run_id", "model_sha256"):
            if key not in receipt or key not in report or receipt[key] != report[key]:
                raise ValueError(f"The ZIP and Evaluation JSON differ on {key}. Select files from one export.")
        for item in sorted(TEST):
            info = archive.getinfo(item + ".wav")
            if not 0 < info.file_size <= 8_000_000:
                raise ValueError(f"Invalid WAV size for {item}.")
            try:
                # Reading the whole member checks the ZIP CRC.
                with sf.SoundFile(io.BytesIO(archive.read(info))) as audio:
                    if (audio.format, audio.subtype, audio.samplerate, audio.channels, audio.frames) != (
                        "WAV", "PCM_24", RATE, 2, FRAMES
                    ):
                        raise ValueError(f"{item} must be 30-second, 44.1 kHz stereo PCM 24-bit WAV.")
                    if item in ids:
                        samples = audio.buffer_read(FRAMES, dtype="int16")
                        if len(samples) != FRAMES * 4:
                            raise ValueError(f"Incomplete audio for {item}.")
                        previews[item] = wav_bytes(samples)
                    else:
                        audio.seek(FRAMES - 1)
                        if len(audio.buffer_read(1, dtype="int16")) != 4:
                            raise ValueError(f"Incomplete audio for {item}.")
            except (BadZipFile, RuntimeError) as error:
                raise ValueError(f"Invalid WAV for {item}.") from error
    stream.seek(0)
    return dict(track=track, scope=scope or "", dataset=dataset, evaluation=summary,
                modelHash=report["model_sha256"], runId=report["run_id"]), previews
