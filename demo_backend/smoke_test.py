"""Exercise the demo against the configured private bucket using synthetic audio."""

import argparse
import hashlib
import io
import json
import math
import tempfile
import wave
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from fastapi.testclient import TestClient

from .database import Database
from .server import create_app, token
from .storage import S3Storage
from .submissions import EVALUATION, FRAMES, RATE, RELEASE, TEST


HEADERS = {"X-OpenRestor-Demo": "1"}


def fixture(directory, pilot, track="simple-blind", run="1"):
    archive = directory / "restored_test.zip"
    report = directory / "evaluation_metrics.json"
    pcm = b"".join(round(200000 * math.sin(2 * math.pi * 440 * i / RATE)).to_bytes(3, "little", signed=True) * 2
                   for i in range(RATE))
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setparams((2, 3, RATE, FRAMES, "NONE", "not compressed"))
        wav.writeframes(pcm * 30)
    receipt = dict(schema_version=1, split="test", track=track, degradation_class="noise",
                   data_release=RELEASE["dataRelease"], run_id=run * 32, model_sha256=run * 64)
    with ZipFile(archive, "w", ZIP_DEFLATED, compresslevel=1) as bundle:
        bundle.writestr("submission_manifest.json", json.dumps(receipt))
        for item in sorted(TEST):
            bundle.writestr(item + ".wav", output.getbuffer())
    ids = sorted(EVALUATION)[:3] if pilot else sorted(EVALUATION)
    values = dict(receipt, schema_version=2, split="evaluation",
                  test_zip_sha256=hashlib.sha256(archive.read_bytes()).hexdigest(),
                  pilot=pilot, scored_count=len(ids), metric_pack="synthetic_demo_fixture",
                  items=[dict(id=item) for item in ids], mean={"si_sdr_db": {"restored": 12.0}})
    report.write_text(json.dumps(values))
    return archive, report


def check(response, status=200):
    assert response.status_code == status, (response.request.url.path, response.status_code, response.text[:240])
    return response


def smoke(storage, directory):
    app = create_app(storage, directory / "workspace.sqlite3")
    owner, visitor, stranger = (TestClient(app, headers=HEADERS) for _ in range(3))
    cards = []
    check(owner.post("/api/session"), 204)
    check(stranger.post("/api/session"), 204)
    files = fixture(directory, True)

    def upload(name, target="/api/cards", json_file=None):
        archive, report = files
        with archive.open("rb") as wavs, (json_file or report).open("rb") as metrics:
            return owner.post(target, data={"name": name, "version": "v1.0"},
                              files={"zips": (archive.name, wavs), "reports": (report.name, metrics)})

    tampered = directory / "wrong-track.json"
    tampered.write_text(files[1].read_text().replace('"simple-blind"', '"simple-informed"'))
    check(upload("Wrong track", json_file=tampered), 422)
    assert "Wrong track" not in check(owner.get("/designs/workspace.html")).text

    def result(card):
        return card["results"]["Noise"]

    try:
        pilot = check(upload("Pilot tone")).json()
        cards.append(pilot)
        pilot_path = "/api/cards/" + pilot["id"]
        assert result(pilot)["evaluation"]["pilot"] is True
        check(owner.put(pilot_path + "/publish", json={"code": "https://example.org/demo"}), 422)
        files = fixture(directory, False, track="simple-informed", run="2")
        full = check(upload("Complete tone")).json()
        cards.append(full)
        assert full["track"] == "Synthetic Simple Informed"
        path = "/api/cards/" + full["id"]
        outputs = result(full)["remoteAudio"]
        assert len(outputs) == 10
        audio = next(iter(outputs.values()))
        owner_audio = check(owner.get(audio, headers={"Range": "bytes=0-63"}), 206)
        assert owner_audio.content.startswith(b"RIFF") and len(owner_audio.content) == 64
        check(visitor.get(audio), 404)
        check(stranger.get(audio), 404)
        check(stranger.put(path + "/publish", json={"code": "https://example.org/demo"}), 404)
        check(visitor.post("/api/session", headers={"X-OpenRestor-Demo": "0"}), 403)
        assert "Complete tone" not in check(stranger.get("/designs/workspace.html")).text

        for anonymous in (False, True):
            link = check(owner.post(path + "/shares", json={"anonymous": anonymous})).json()
            shared = "/designs/model.html?shared=" + link["token"]
            page = check(visitor.get(shared)).text
            assert ("Complete tone" in page) is not anonymous
            assert full["id"] not in page
            assert result(full)["audioRevision"] not in page
            payload = json.loads(page.split("window.OR_DEMO_BOOTSTRAP=", 1)[1].split(";</script>", 1)[0])
            shared_audio = next(iter(result(payload["shared"]["card"])["remoteAudio"].values()))
            check(visitor.get(shared_audio, headers={"Range": "bytes=0-63"}), 206)
            check(owner.delete("/api/shares/" + link["token"]), 204)
            check(visitor.get(shared_audio), 404)

        studies = [
            check(owner.post("/api/studies", json={"card": full["id"], "scope": "Noise", "name": "Private baseline", "comparisons": 3})).json(),
            check(owner.post("/api/studies", json={"card": full["id"], "scope": "Noise", "name": "Private A/B",
                                                  "opponent": pilot["id"], "comparisons": 3})).json(),
        ]
        for study in studies:
            study_path = "/api/studies/" + study["id"]
            for position in range(1, 4):
                round_ = check(visitor.post(study_path + "/round")).json()
                assert round_["position"] == position
                assert set(round_) == {"round", "position", "total", "audio"}
                assert check(visitor.post(study_path + "/round")).json() == round_
                for endpoint in round_["audio"].values():
                    assert full["id"] not in endpoint and pilot["id"] not in endpoint
                    check(stranger.get(endpoint), 404)
                    heard = check(visitor.get(endpoint, headers={"Range": "bytes=0-63"}), 206)
                    assert heard.content[:44] == owner_audio.content[:44]
                vote = {"round": round_["round"], "choice": "tie"}
                check(visitor.post(study_path + "/vote", json=vote), 204)
                check(visitor.post(study_path + "/vote", json=vote), 409)
            assert check(visitor.post(study_path + "/round")).json()["done"] is True
            page = check(owner.get("/designs/studies.html")).text
            payload = json.loads(page.split("window.OR_DEMO_BOOTSTRAP=", 1)[1].split(";</script>", 1)[0])
            stats = next(item for item in payload["studies"] if item["id"] == study["id"])
            assert (stats["votes"], stats["listeners"], stats["score"]) == (3, 1, 50)
            check(owner.delete(study_path), 204)
            check(visitor.post(study_path + "/round"), 404)
            check(visitor.get(round_["audio"]["a"]), 404)

        long_study = check(owner.post("/api/studies", json={
            "card": full["id"], "scope": "Noise", "name": "100 comparisons",
            "opponent": pilot["id"], "comparisons": 100,
        })).json()
        assert long_study["maxComparisons"] == long_study["comparisons"] == 100
        long_path = "/api/studies/" + long_study["id"]
        first = check(visitor.post(long_path + "/round")).json()
        assert first["total"] == 100
        state = Database(directory / "workspace.sqlite3")
        with state.connect() as db:
            rows = db.execute("SELECT * FROM rounds WHERE study = ?", (long_study["id"],)).fetchall()
        assert {row["item"] for row in rows} == TEST
        from .submissions import CATALOG
        preview_ids = {entry["id"] for entry in CATALOG["simple-noise"]}
        extended = next(row for row in rows if row["item"] not in preview_ids)
        for side in ("a", "b"):
            response = check(visitor.get(
                f"{long_path}/audio/{extended['id']}/{side}", headers={"Range": "bytes=0-63"}
            ), 206)
            assert response.content == owner_audio.content
        vote = dict(round=first["round"], choice="tie")
        check(visitor.post(long_path + "/vote", json=vote), 204)
        returning = TestClient(app, headers=HEADERS)
        returning.cookies.update(visitor.cookies)
        assert check(returning.post(long_path + "/round")).json()["position"] == 2
        check(owner.delete(long_path), 204)

        check(owner.put(path + "/publish", json={"code": "https://example.org/demo"}))
        assert "Complete tone" in check(visitor.get("/designs/leaderboard.html")).text
        check(visitor.get(audio, headers={"Range": "bytes=0-63"}), 206)
        check(visitor.get(result(full)["downloads"]["zip"]), 404)
        check(owner.get(result(full)["downloads"]["json"]))
        check(owner.delete(path + "/publish"))
        check(visitor.get(audio), 404)
        assert "Complete tone" not in check(visitor.get("/designs/leaderboard.html")).text
    finally:
        for card in cards:
            check(owner.delete("/api/cards/" + card["id"]), 204)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bucket")
    parser.add_argument("--fixture", type=Path, help="Write just the private pilot fixture to this folder.")
    options = parser.parse_args()
    if options.fixture:
        options.fixture.mkdir(parents=True, exist_ok=True)
        fixture(options.fixture, pilot=True)
        return
    if not options.bucket:
        parser.error("--bucket or --fixture is required")
    prefix = "openrestor-demo/smoke-" + token()
    store = S3Storage(options.bucket, "https://s3.epfl.ch", "openrestor-private-read", "openrestor-private-write", prefix)
    with tempfile.TemporaryDirectory() as temporary:
        smoke(store, Path(temporary))
    remaining = store.reader.list_objects_v2(Bucket=store.bucket, Prefix=prefix + "/")
    assert remaining["KeyCount"] == 0, "Smoke-test objects were not removed."
    print("S3 smoke passed: upload, track validation, private audio, both share modes, blind comparisons, publication and cleanup.")


if __name__ == "__main__":
    main()
