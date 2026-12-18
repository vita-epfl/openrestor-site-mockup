"""Regression checks for study sizing, resume and full-archive audio access."""

import io
import json
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from fastapi.testclient import TestClient

from .database import Database
from .server import LISTENER, create_app
from .smoke_test import HEADERS, fixture
from .storage import S3Storage
from .submissions import CATALOG, TEST


class ObjectReader:
    def __init__(self, content):
        self.content = content
        self.reads = []

    def head_object(self, **options):
        return {"ContentLength": len(self.content)}

    def get_object(self, **options):
        start, end = map(int, options["Range"].removeprefix("bytes=").split("-"))
        self.reads.append((start, end))
        content = self.content[start:end + 1]
        return {"Body": io.BytesIO(content), "ContentLength": len(content),
                "ContentRange": f"bytes {start}-{end}/{len(self.content)}"}


class StudyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory()
        cls.root = Path(cls.temporary.name)
        archive, _ = fixture(cls.root, pilot=True)
        cls.archive = archive.read_bytes()

    @classmethod
    def tearDownClass(cls):
        cls.temporary.cleanup()

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name) / "workspace.sqlite3"
        self.store = S3Storage.__new__(S3Storage)
        self.store.reader = ObjectReader(self.archive)
        self.store.bucket = "test"
        self.store.prefix = "openrestor-demo/test"
        self.app = create_app(self.store, self.path)
        self.owner = TestClient(self.app, headers=HEADERS)
        self.listener = TestClient(self.app, headers=HEADERS)
        self.assertEqual(self.owner.post("/api/session").status_code, 204)
        self.state = Database(self.path)
        with self.state.connect(write=True) as db:
            for card in ("one", "two"):
                db.execute("INSERT INTO cards(id,owner,name,version,track,date) VALUES (?, ?, ?, ?, ?, ?)",
                           (card, self.owner.cookies["openrestor_demo"], card, "v1.0", "simple-blind", "Today"))
                data = dict(dataset="simple-noise", track="simple-blind", scope="noise", modelHash="a" * 64,
                            evaluation=dict(pilot=True, count=3, expected=2389, values={"si_sdr_db": 12}))
                db.execute("INSERT INTO results(id,card,scope,data) VALUES (?,?,?,?)",
                           ("result-" + card, card, "noise", json.dumps(data)))

    def create(self, comparisons=100, opponent="two"):
        return self.owner.post("/api/studies", json=dict(card="one", scope="Noise", name="Study",
                                                        opponent=opponent, comparisons=comparisons))

    def test_limits_and_common_ids(self):
        for count in (0, -1, 101, 1.5, True, "10"):
            self.assertEqual(self.create(count).status_code, 422, count)
        self.assertEqual(self.create(11, opponent="").status_code, 422)
        self.assertEqual(self.create(10, opponent="").json()["maxComparisons"], 10)
        with self.state.connect(write=True) as db:
            raw = json.loads(db.execute("SELECT data FROM results WHERE card='two'").fetchone()[0])
            raw["testIds"] = sorted(TEST)[:17]
            db.execute("UPDATE results SET data=? WHERE card='two'", (json.dumps(raw),))
        self.assertEqual(self.create(18).status_code, 422)
        self.assertEqual(self.create(17).json()["maxComparisons"], 17)

    def test_full_pool_resume_and_legacy(self):
        study = self.create().json()["id"]
        endpoint = f"/api/studies/{study}"
        first = self.listener.post(endpoint + "/round").json()
        self.assertEqual(first["total"], 100)
        self.assertEqual(first, self.listener.post(endpoint + "/round").json())
        with self.state.connect() as db:
            rows = db.execute("SELECT item FROM rounds WHERE study=?", (study,)).fetchall()
            self.assertEqual({row["item"] for row in rows}, TEST)
        seen = set()
        for index in range(1, 101):
            round_ = self.listener.post(endpoint + "/round").json()
            self.assertEqual(round_["position"], index)
            self.assertNotIn(round_["round"], seen)
            seen.add(round_["round"])
            vote = dict(round=round_["round"], choice="tie")
            self.assertEqual(self.listener.post(endpoint + "/vote", json=vote).status_code, 204)
            if index == 10:
                returning = TestClient(self.app, headers=HEADERS)
                returning.cookies.set(LISTENER, self.listener.cookies[LISTENER])
                self.listener = returning
            if index == 50:
                self.assertEqual(self.listener.post(endpoint + "/vote", json=vote).status_code, 409)
        self.assertEqual(self.listener.post(endpoint + "/round").json(), dict(done=True, total=100))
        with self.state.connect() as db:
            choices = db.execute("SELECT count(*) FROM rounds WHERE study=? AND choice IS NOT NULL", (study,)).fetchone()[0]
            self.assertEqual(choices, 100)
        legacy = self.create(3).json()["id"]
        with self.state.connect(write=True) as db:
            raw = json.loads(db.execute("SELECT data FROM studies WHERE token=?", (legacy,)).fetchone()[0])
            del raw["comparisons"], raw["items"]
            db.execute("UPDATE studies SET data=? WHERE token=?", (json.dumps(raw), legacy))
        self.assertEqual(self.listener.post(f"/api/studies/{legacy}/round").json()["total"], 3)

    def test_archive_playback_and_revocation(self):
        study = self.create().json()["id"]
        self.listener.post(f"/api/studies/{study}/round")
        previews = {entry["id"] for entry in CATALOG["simple-noise"]}
        with self.state.connect() as db:
            row = next(row for row in db.execute("SELECT * FROM rounds WHERE study=?", (study,))
                       if row["item"] not in previews)
        audio = f"/api/studies/{study}/audio/{row['id']}"
        for side in ("a", "b"):
            response = self.listener.get(audio + "/" + side, headers={"Range": "bytes=0-63"})
            self.assertEqual(response.status_code, 206)
            self.assertEqual(len(response.content), 64)
            self.assertTrue(response.content.startswith(b"RIFF"))
            self.assertEqual(response.headers["cache-control"], "private, no-store")
        self.assertTrue(self.store.reader.reads)
        self.assertLess(sum(end - start + 1 for start, end in self.store.reader.reads), len(self.archive))
        stranger = TestClient(self.app)
        self.assertEqual(stranger.get(audio + "/a").status_code, 404)
        self.assertEqual(self.owner.delete(f"/api/studies/{study}").status_code, 204)
        self.assertEqual(self.listener.get(audio + "/a").status_code, 404)

    def test_concurrent_rounds_share_one_assignment(self):
        study = self.create(25).json()["id"]
        self.listener.post(f"/api/studies/{study}/round")
        listener = self.listener.cookies[LISTENER]
        def retrieve(_):
            client = TestClient(self.app, headers=HEADERS)
            client.cookies.set(LISTENER, listener)
            return client.post(f"/api/studies/{study}/round").json()
        with ThreadPoolExecutor(max_workers=2) as pool:
            rounds = list(pool.map(retrieve, range(2)))
        self.assertEqual(rounds[0], rounds[1])
        with self.state.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM rounds WHERE study=?", (study,)).fetchone()[0], 25)


if __name__ == "__main__":
    unittest.main()
