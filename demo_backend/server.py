import argparse
import json
import logging
import re
import secrets
import subprocess
from datetime import date
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import BadZipFile

import uvicorn
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool
from starlette.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response
from starlette.staticfiles import StaticFiles

from .database import Database, card_row, results
from .storage import PRIVATE, S3Storage
from .submissions import CATALOG, CLASSES, MAX_JSON, MAX_ZIP, ROOT, TEST, TRACKS, check_upload, json_object, wav_bytes


OWNER = "openrestor_demo"
LISTENER = "openrestor_listener"
ROUNDS = 3
USER = {"name": "Demo researcher", "email": "", "org": "Demo workspace"}
LOG = logging.getLogger(__name__)
RANGE = re.compile(r"bytes=(\d{1,12})?-(\d{1,12})?")


class Resources(BaseModel):
    code: str = Field(default="", max_length=2048)
    weights: str = Field(default="", max_length=2048)
    paper: str = Field(default="", max_length=2048)


class Share(BaseModel):
    anonymous: bool = False


class Study(BaseModel):
    card: str
    scope: str = ""
    opponent: str = ""
    name: str = Field(min_length=1, max_length=100)
    comparisons: int = Field(default=10, ge=1, le=100, strict=True)


class Vote(BaseModel):
    round: str
    choice: str


def missing():
    raise HTTPException(404, "This item is unavailable.")


def token():
    return secrets.token_urlsafe(24)


def date_label():
    return date.today().strftime("%b %d, %Y")


def set_cookie(response, name, value, request, max_age=604800):
    response.set_cookie(name, value, httponly=True, samesite="lax",
                        secure=request.url.scheme == "https", max_age=max_age)


def session(db, request):
    owner = request.cookies.get(OWNER)
    return owner if owner and db.execute("SELECT 1 FROM sessions WHERE id = ?", (owner,)).fetchone() else None


def owned_card(db, request, card):
    row = card_row(db, card)
    if not row or row["owner"] != session(db, request):
        missing()
    return row


def published_results(items):
    return [result for result in items if not result["evaluation"]["pilot"]]


def prefix_for(card, result):
    return f"cards/{card}/{result}"


def project_card(db, card, request, share=None, *, public=False):
    owner = not share and not public and session(db, request) == card["owner"]
    anonymous = share and share["anonymous"]
    path = f"/api/shares/{share['token']}" if share else f"/api/cards/{card['id']}"
    entries = {}
    items = results(db, card["id"])
    if public:
        items = published_results(items)
    for result in items:
        revision = result["id"]
        dataset = result["dataset"]
        label = CLASSES.get(result["scope"], "")
        route_key = (result["scope"] or "multiple") if share else revision
        url = f"{path}/audio/{route_key}"
        entry = entries[label] = dict(
            metrics=True, files=len(TEST), evaluation=result["evaluation"], hasLocalAudio=True,
            listeningDataset=dataset,
            remoteAudio={entry["id"]: f"{url}/{entry['id']}" for entry in CATALOG[dataset]},
        )
        if not share:
            entry["audioRevision"] = revision
        if owner or public:
            entry["modelHash"] = result["modelHash"]
        if owner:
            entry["testIds"] = result.get("testIds", sorted(TEST))
            entry["downloads"] = {
                kind: f"{path}/files/{revision}/{kind}" for kind in ("zip", "json")
            }
        # Use an opaque, per-link equality marker for aggregate checks on shares.
        if share and result["track"] == "simple-blind":
            entry["modelHash"] = share["token"]
    preferred = CLASSES.get(card["preferred"], "")
    if preferred not in entries and entries:
        preferred = next(iter(entries))
    result = dict(id=share["token"] if share else card["id"], name="Anonymous model" if anonymous else card["name"],
                  ver="" if anonymous else card["version"], track=TRACKS[card["track"]],
                  status="published" if card["published"] else "private", owned=bool(owner),
                  date="" if anonymous else card["date"], preferredClass=preferred, cls="")
    if not anonymous:
        result.update(json.loads(card["details"]))
    if card["track"].startswith("simple-"):
        result["results"] = entries
    else:
        result.update(entries.get("", {}))
    return result


def project_study(db, row):
    votes, listeners, points = db.execute(
        """SELECT count(*), count(DISTINCT listener),
        coalesce(sum(CASE WHEN choice = own_side THEN 1.0 WHEN choice = 'tie' THEN .5 ELSE 0 END), 0)
        FROM rounds WHERE study = ? AND choice IS NOT NULL""", (row["token"],)
    ).fetchone()
    data = json.loads(row["data"])
    return dict(id=row["token"], card=row["card"], opponent=row["opponent"], name=row["name"], date=row["date"],
                status="active" if row["active"] else "closed", votes=votes, listeners=listeners,
                comparisons=data.get("comparisons", ROUNDS),
                maxComparisons=len(data.get("items", CATALOG[data["dataset"]])),
                scope=CLASSES.get(data["dataset"].removeprefix("simple-"), ""),
                score=round(100 * points / votes) if votes >= ROUNDS else None)


def byte_range(request):
    value = request.headers.get("range")
    if value:
        match = RANGE.fullmatch(value)
        if not match or not any(match.groups()):
            raise HTTPException(416, "Expected one byte range.")
    return value


@lru_cache(maxsize=12)
def local_audio(dataset, item, variant):
    suffix = "mp3" if dataset in {"simple-noise", "multiple-blind"} else "opus"
    path = ROOT / "audio/model-cards" / dataset / f"{item}-{variant}.{suffix}"
    if not path.is_file():
        missing()
    result = subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-i", str(path), "-map", "0:a:0",
         "-ar", "44100", "-ac", "2", "-t", "30", "-f", "s16le", "pipe:1"],
        capture_output=True, timeout=30, check=True,
    )
    return wav_bytes(result.stdout[:5292000].ljust(5292000, b"\0"))


def local_response(content, requested):
    headers = {**PRIVATE, "Accept-Ranges": "bytes"}
    if not requested:
        return Response(content, media_type="audio/wav", headers=headers)
    left, right = RANGE.fullmatch(requested).groups()
    length = len(content)
    start = int(left) if left else max(0, length - int(right))
    end = min(int(right), length - 1) if left and right else length - 1
    if start > end:
        return Response(status_code=416, headers={**headers, "Content-Range": f"bytes */{length}"})
    headers["Content-Range"] = f"bytes {start}-{end}/{length}"
    return Response(content[start:end + 1], status_code=206, media_type="audio/wav", headers=headers)


def create_app(storage, database_path):
    state = Database(Path(database_path))
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def protect_mutations(request, call_next):
        if request.url.path.startswith("/api/") and request.method not in {"GET", "HEAD"}:
            if request.headers.get("X-OpenRestor-Demo") != "1":
                return JSONResponse({"detail": "Expected a same-origin demo request."}, status_code=403)
        response = await call_next(request)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = PRIVATE["Cache-Control"]
        return response

    @app.post("/api/session")
    def sign_in(request: Request):
        with state.connect(write=True) as db:
            owner = session(db, request)
            if not owner:
                owner = token()
                db.execute("INSERT INTO sessions VALUES (?)", (owner,))
        response = Response(status_code=204)
        set_cookie(response, OWNER, owner, request)
        return response

    @app.delete("/api/session")
    def sign_out():
        response = Response(status_code=204)
        response.delete_cookie(OWNER)
        return response

    def import_exports(request, form, card_id):
        zips, reports = form.getlist("zips"), form.getlist("reports")
        if not 1 <= len(zips) == len(reports) <= len(CLASSES):
            raise HTTPException(422, "Choose one Test ZIP and Evaluation JSON per result.")
        name = str(form.get("name", "")).strip()
        version = str(form.get("version", ""))
        if not card_id and (not 1 <= len(name) <= 100 or not re.fullmatch(r"v\d\.\d", version, re.ASCII)):
            raise HTTPException(422, "Enter a model name and select a version.")
        new_id = card_id or token()
        new_objects = []
        submitted = []

        def put(path, data, kind):
            new_objects.append(path)
            storage.put(path, data, kind)

        try:
            for archive, report in zip(zips, reports, strict=True):
                if (not getattr(archive, "size", None) or archive.size > MAX_ZIP
                        or not getattr(report, "size", None) or report.size > MAX_JSON):
                    raise ValueError("Invalid file or size. Choose a Test ZIP (up to 805 MB) and JSON (up to 32 MiB).")
                raw = report.file.read()
                parsed = json_object(raw)
                result_id = token()
                prefix = prefix_for(new_id, result_id)
                # Python 3.10's SpooledTemporaryFile has no seekable() for ZipFile.
                with open(archive.file.fileno(), "rb", closefd=False) as stream:
                    result, previews = check_upload(stream, parsed)
                    put(f"{prefix}/restored_test.zip", stream, "application/zip")
                put(f"{prefix}/evaluation_metrics.json", raw, "application/json")
                for item, audio in previews.items():
                    put(f"{prefix}/{item}.wav", audio, "audio/wav")
                submitted.append((result_id, result))

            track = submitted[0][1]["track"]
            scopes = {result["scope"] for _, result in submitted}
            if any(result["track"] != track for _, result in submitted) or len(scopes) != len(submitted):
                raise ValueError("A card needs one track and at most one export per degradation.")
            with state.connect(write=True) as db:
                owner = session(db, request)
                if not owner:
                    raise HTTPException(401, "Sign into the demo workspace first.")
                if card_id:
                    card = owned_card(db, request, card_id)
                    if card["track"] != track:
                        raise ValueError("This export belongs to a different track.")
                    if card["published"] and any(result["evaluation"]["pilot"] for _, result in submitted):
                        raise ValueError("Published cards require complete Evaluation results for new uploads.")
                else:
                    duplicate = db.execute(
                        "SELECT 1 FROM cards WHERE owner = ? AND name = ? AND version = ? AND track = ?",
                        (owner, name, version, track),
                    ).fetchone()
                    if duplicate:
                        raise ValueError("This model version already exists on this track. Update its card instead.")
                    db.execute("INSERT INTO cards(id, owner, name, version, track, date) VALUES (?, ?, ?, ?, ?, ?)",
                               (new_id, owner, name, version, track, date_label()))
                if track == "simple-blind":
                    hashes = {result["modelHash"] for result in
                              [*results(db, new_id), *(data for _, data in submitted)]}
                    if len(hashes) > 1:
                        raise ValueError("Synthetic Simple Blind uses one model across all classes. Create a new version.")
                for result_id, result in submitted:
                    scope = result["scope"]
                    db.execute("UPDATE results SET active = 0 WHERE card = ? AND scope = ?", (new_id, scope))
                    db.execute("INSERT INTO results(id, card, scope, data) VALUES (?, ?, ?, ?)",
                               (result_id, new_id, scope, json.dumps(result)))
                db.execute("UPDATE cards SET preferred = ?, date = ? WHERE id = ?",
                           (submitted[-1][1]["scope"], date_label(), new_id))
                return project_card(db, card_row(db, new_id), request)
        except Exception as error:
            storage.discard(new_objects)
            if isinstance(error, (ValueError, BadZipFile, OverflowError, UnicodeError, RecursionError)):
                raise HTTPException(422, str(error)) from error
            if isinstance(error, (ClientError, BotoCoreError)):
                LOG.exception("Could not upload demo export")
                raise HTTPException(503, "Storage is temporarily unavailable. Try the same export again.") from error
            raise

    @app.post("/api/cards")
    @app.post("/api/cards/{card_id}/results")
    async def upload(request: Request, card_id: str = ""):
        with state.connect() as db:
            if not session(db, request):
                raise HTTPException(401, "Sign into the demo workspace first.")
            if card_id:
                owned_card(db, request, card_id)
        async with request.form(max_files=2 * len(CLASSES), max_fields=4) as form:
            return await run_in_threadpool(import_exports, request, form, card_id)

    @app.patch("/api/cards/{card}/details")
    @app.put("/api/cards/{card}/publish")
    def resources(card: str, values: Resources, request: Request):
        publishing = request.method == "PUT"
        info = {key: url.strip() for key, url in values.model_dump().items()}
        for url in filter(None, info.values()):
            try:
                parsed = urlsplit(url)
                if parsed.scheme in {"http", "https"} and parsed.hostname and not re.search(r"\s", url):
                    continue
            except ValueError:
                pass
            raise HTTPException(422, "Model resources must use valid HTTP(S) links.")
        with state.connect(write=True) as db:
            current = owned_card(db, request, card)
            public = bool(current["published"] or publishing)
            if public and (not info["code"] or not published_results(results(db, card))):
                raise HTTPException(422, "Publishing requires a public code link and at least one complete result.")
            db.execute("UPDATE cards SET details = ?, published = ? WHERE id = ?", (json.dumps(info), public, card))
            return project_card(db, card_row(db, card), request)

    @app.delete("/api/cards/{card}/publish")
    def unpublish(card: str, request: Request):
        with state.connect(write=True) as db:
            owned_card(db, request, card)
            db.execute("UPDATE cards SET published = 0 WHERE id = ?", (card,))
            return project_card(db, card_row(db, card), request)

    @app.delete("/api/cards/{card}")
    def delete_card(card: str, request: Request):
        objects = []
        with state.connect(write=True) as db:
            owned_card(db, request, card)
            for row in db.execute("SELECT id, data FROM results WHERE card = ?", (card,)):
                prefix = prefix_for(card, row["id"])
                objects.extend(f"{prefix}/{entry['id']}.wav" for entry in CATALOG[json.loads(row["data"])["dataset"]])
                objects.extend(f"{prefix}/{filename}" for filename in ("restored_test.zip", "evaluation_metrics.json"))
            db.execute("UPDATE studies SET active = 0 WHERE card = ? OR opponent = ?", (card, card))
            db.execute("DELETE FROM cards WHERE id = ?", (card,))
        storage.discard(objects)
        return Response(status_code=204)

    @app.post("/api/cards/{card}/shares")
    def share_card(card: str, values: Share, request: Request):
        with state.connect(write=True) as db:
            row = owned_card(db, request, card)
            share = token()
            db.execute("INSERT INTO shares VALUES (?, ?, ?)", (share, card, values.anonymous))
        return dict(token=share, card=card, label=f"{row['name']} {row['version']}" +
                    (" · anonymous" if values.anonymous else ""))

    @app.delete("/api/shares/{share}")
    def revoke(share: str, request: Request):
        with state.connect(write=True) as db:
            row = db.execute("SELECT card FROM shares WHERE token = ?", (share,)).fetchone()
            if not row:
                missing()
            owned_card(db, request, row["card"])
            db.execute("DELETE FROM shares WHERE token = ?", (share,))
        return Response(status_code=204)

    def current_result(db, card, revision, allow_pilot):
        match = next((item for item in results(db, card) if item["id"] == revision), None)
        if not match or (match["evaluation"]["pilot"] and not allow_pilot):
            missing()
        return match

    def audio_response(db, request, card, revision, item, private):
        result = current_result(db, card, revision, private)
        if not any(entry["id"] == item for entry in CATALOG[result["dataset"]]):
            missing()
        return storage.response(f"{prefix_for(card, revision)}/{item}.wav", byte_range(request), "audio/wav")

    @app.get("/api/cards/{card}/audio/{revision}/{item}")
    def card_audio(card: str, revision: str, item: str, request: Request):
        with state.connect() as db:
            row = card_row(db, card)
            owner = row and row["owner"] == session(db, request)
            if not row or not (owner or row["published"]):
                missing()
            return audio_response(db, request, card, revision, item, owner)

    @app.get("/api/cards/{card}/files/{revision}/{kind}")
    def get_file(card: str, revision: str, kind: str, request: Request):
        types = {"zip": ("restored_test.zip", "application/zip"),
                 "json": ("evaluation_metrics.json", "application/json")}
        if kind not in types:
            missing()
        filename, media_type = types[kind]
        with state.connect() as db:
            owned_card(db, request, card)
            current_result(db, card, revision, True)
            return storage.response(f"{prefix_for(card, revision)}/{filename}", byte_range(request), media_type, filename)

    @app.get("/api/shares/{share}/audio/{scope}/{item}")
    def share_audio(share: str, scope: str, item: str, request: Request):
        with state.connect() as db:
            row = db.execute("SELECT card FROM shares WHERE token = ?", (share,)).fetchone()
            if not row:
                missing()
            selected = next((result for result in results(db, row["card"])
                             if (result["scope"] or "multiple") == scope), None)
            if not selected:
                missing()
            return audio_response(db, request, row["card"], selected["id"], item, True)

    @app.post("/api/studies")
    def create_study(values: Study, request: Request):
        with state.connect(write=True) as db:
            card = owned_card(db, request, values.card)
            scope = next((key for key, label in CLASSES.items() if label == values.scope), values.scope)
            chosen = next((item for item in results(db, values.card) if item["scope"] == scope), None)
            if not chosen:
                raise HTTPException(422, "Select an uploaded result for the study.")
            opponent = None
            if values.opponent:
                owned_card(db, request, values.opponent)
                opponent = next((item for item in results(db, values.opponent)
                                 if item["dataset"] == chosen["dataset"]), None)
                if values.opponent == values.card or not opponent:
                    raise HTTPException(422, "Choose a different model with a result for the same Test inputs.")
            available = set(chosen.get("testIds", TEST))
            other_ids = opponent.get("testIds", TEST) if opponent else [
                entry["id"] for entry in CATALOG[chosen["dataset"]]
            ]
            items = sorted(available.intersection(other_ids))
            if values.comparisons > len(items):
                raise HTTPException(422, f"These results share {len(items)} Test excerpts. Choose at most {len(items)} comparisons.")
            name = values.name.strip()
            if not name:
                raise HTTPException(422, "Enter a study name.")
            study = token()
            data = dict(result=chosen["id"], dataset=chosen["dataset"],
                        opponent=opponent["id"] if opponent else None,
                        comparisons=values.comparisons, items=items)
            db.execute(
                "INSERT INTO studies(token, owner, card, opponent, name, data, date) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (study, card["owner"], values.card, values.opponent or None, name, json.dumps(data), date_label()),
            )
            return project_study(db, db.execute("SELECT * FROM studies WHERE token = ?", (study,)).fetchone())

    @app.delete("/api/studies/{study}")
    def close_study(study: str, request: Request, remove: bool = False):
        with state.connect(write=True) as db:
            row = db.execute("SELECT * FROM studies WHERE token = ? AND owner = ?", (study, session(db, request))).fetchone()
            if not row:
                missing()
            if remove:
                db.execute("DELETE FROM studies WHERE token = ?", (study,))
            else:
                db.execute("UPDATE studies SET active = 0 WHERE token = ?", (study,))
        return Response(status_code=204)

    def active_study(db, study):
        row = db.execute("SELECT * FROM studies WHERE token = ? AND active = 1", (study,)).fetchone()
        if not row:
            missing()
        return row

    @app.post("/api/studies/{study}/round")
    def next_round(study: str, request: Request):
        existing = request.cookies.get(LISTENER, "")
        listener = existing if re.fullmatch(r"[\w-]{32}", existing, re.ASCII) else token()
        with state.connect(write=True) as db:
            row = active_study(db, study)
            data = json.loads(row["data"])
            count = data.get("comparisons", ROUNDS)
            rounds = db.execute("SELECT * FROM rounds WHERE study = ? AND listener = ? ORDER BY position",
                                (study, listener)).fetchall()
            if not rounds:
                items = data.get("items", [entry["id"] for entry in CATALOG[data["dataset"]]])
                selected = secrets.SystemRandom().sample(items, count)
                db.executemany("INSERT INTO rounds(id, study, listener, position, item, own_side) VALUES (?, ?, ?, ?, ?, ?)",
                               [(token(), study, listener, index, item, secrets.choice(["a", "b"]))
                                for index, item in enumerate(selected, 1)])
                rounds = db.execute("SELECT * FROM rounds WHERE study = ? AND listener = ? ORDER BY position",
                                    (study, listener)).fetchall()
            ongoing = next((round_ for round_ in rounds if round_["choice"] is None), None)
        if ongoing:
            base = f"/api/studies/{study}/audio/{ongoing['id']}"
            has_input = any(entry["id"] == ongoing["item"] for entry in CATALOG[data["dataset"]])
            sides = ("input", "a", "b") if has_input else ("a", "b")
            payload = dict(round=ongoing["id"], position=ongoing["position"], total=count,
                           audio={side: f"{base}/{side}" for side in sides})
        else:
            payload = dict(done=True, total=count)
        response = JSONResponse(payload)
        set_cookie(response, LISTENER, listener, request, max_age=30 * 86400)
        return response

    @app.post("/api/studies/{study}/vote")
    def vote(study: str, values: Vote, request: Request):
        if values.choice not in {"a", "b", "tie"}:
            raise HTTPException(422, "Select A, B or tie.")
        with state.connect(write=True) as db:
            active_study(db, study)
            pending = db.execute(
                "SELECT id FROM rounds WHERE study = ? AND listener = ? AND choice IS NULL ORDER BY position LIMIT 1",
                (study, request.cookies.get(LISTENER)),
            ).fetchone()
            if not pending or pending["id"] != values.round:
                raise HTTPException(409, "This listening round is no longer open.")
            db.execute("UPDATE rounds SET choice = ? WHERE id = ?", (values.choice, values.round))
        return Response(status_code=204)

    @app.get("/api/studies/{study}/audio/{round_id}/{side}")
    def study_audio(study: str, round_id: str, side: str, request: Request):
        if side not in {"input", "a", "b"}:
            missing()
        with state.connect() as db:
            row = active_study(db, study)
            round_ = db.execute("SELECT * FROM rounds WHERE study = ? AND id = ? AND listener = ?",
                                (study, round_id, request.cookies.get(LISTENER))).fetchone()
            if not round_:
                missing()
            item = round_["item"]
            data = json.loads(row["data"])
        requested = byte_range(request)
        if side == round_["own_side"]:
            path = prefix_for(row["card"], data["result"])
        elif side != "input" and data["opponent"]:
            path = prefix_for(row["opponent"], data["opponent"])
        else:
            dataset = data["dataset"]
            variant = "degraded" if side == "input" else "wavecraft-demo" if dataset == "multiple-blind" else "sonic"
            return local_response(local_audio(dataset, item, variant), requested)
        if any(entry["id"] == item for entry in CATALOG[data["dataset"]]):
            return storage.response(f"{path}/{item}.wav", requested, "audio/wav")
        return local_response(storage.archive_audio(f"{path}/restored_test.zip", item), requested)

    @app.get("/")
    def index():
        return RedirectResponse("/designs/index.html")

    @app.get("/designs/{page}")
    def html(page: str, request: Request):
        if not re.fullmatch(r"[a-z][a-z-]*\.html", page):
            path = ROOT / "designs" / page
            if page.startswith(".") or not path.is_file():
                missing()
            return FileResponse(path)
        path = ROOT / "designs" / page
        if not path.is_file():
            missing()
        if page == "demo-study.html":
            return FileResponse(path, headers={**PRIVATE, "Referrer-Policy": "no-referrer"})
        shared = request.query_params.get("shared") if page == "model.html" else None
        with state.connect() as db:
            owner = session(db, request) if not shared else None
            mine = db.execute("SELECT * FROM cards WHERE owner = ? ORDER BY rowid DESC", (owner,)).fetchall()
            public = [] if shared else db.execute("SELECT * FROM cards WHERE published = 1 ORDER BY rowid DESC").fetchall()
            shares = db.execute(
                "SELECT s.*, c.name, c.version FROM shares s JOIN cards c ON c.id = s.card WHERE c.owner = ?", (owner,)
            ).fetchall()
            studies = db.execute("SELECT * FROM studies WHERE owner = ? ORDER BY rowid DESC", (owner,)).fetchall()
            boot = dict(user=USER if owner else None, cards=[project_card(db, c, request) for c in mine],
                        publicCards=[project_card(db, c, request, public=True) for c in public],
                        links=[dict(token=s["token"], card=s["card"], label=f"{s['name']} {s['version']}" +
                                    (" · anonymous" if s["anonymous"] else "")) for s in shares],
                        studies=[project_study(db, s) for s in studies], studyGoal=ROUNDS)
            if shared:
                row = db.execute("SELECT * FROM shares WHERE token = ?", (shared,)).fetchone()
                if row:
                    boot["shared"] = dict(anonymous=bool(row["anonymous"]),
                                          card=project_card(db, card_row(db, row["card"]), request, row))
        # Escape HTML delimiters before embedding untrusted names in a script tag.
        payload = json.dumps(boot).replace("<", "\\u003c")
        html = path.read_text().replace("</head>", f"<script>window.OR_DEMO_BOOTSTRAP={payload};</script>\n</head>", 1)
        return HTMLResponse(html, headers={**PRIVATE, "Referrer-Policy": "no-referrer"})

    for folder in ("audio", "downloads"):
        app.mount(f"/{folder}", StaticFiles(directory=ROOT / folder))
    app.mount("/designs", StaticFiles(directory=ROOT / "designs"))
    return app


def main():
    parser = argparse.ArgumentParser(description="Run the OpenRestor demo workspace on a local port.")
    parser.add_argument("--bucket", required=True)
    parser.add_argument("--endpoint", default="https://s3.epfl.ch")
    parser.add_argument("--read-profile", default="openrestor-private-read")
    parser.add_argument("--write-profile", default="openrestor-private-write")
    parser.add_argument("--prefix", default="openrestor-demo")
    parser.add_argument("--db", type=Path, default=ROOT / ".demo-data/workspace.sqlite3")
    parser.add_argument("--port", type=int, default=8766)
    args = parser.parse_args()
    if not re.fullmatch(r"openrestor-demo(?:[-/][A-Za-z0-9_-]+)*", args.prefix):
        parser.error("The demo S3 prefix must start with openrestor-demo.")
    storage = S3Storage(args.bucket, args.endpoint, args.read_profile, args.write_profile, args.prefix)
    uvicorn.run(create_app(storage, args.db), host="127.0.0.1", port=args.port, proxy_headers=False, access_log=False)


if __name__ == "__main__":
    main()
