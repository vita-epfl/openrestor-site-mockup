import json
import sqlite3
from contextlib import contextmanager


SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS cards (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT COLLATE NOCASE NOT NULL,
    version TEXT NOT NULL, track TEXT NOT NULL, published INTEGER NOT NULL DEFAULT 0,
    details TEXT NOT NULL DEFAULT '{}', preferred TEXT NOT NULL DEFAULT '', date TEXT NOT NULL,
    UNIQUE (owner, name, version, track)
);
CREATE TABLE IF NOT EXISTS results (
    id TEXT PRIMARY KEY, card TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    scope TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, data TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS active_result ON results(card, scope) WHERE active = 1;
CREATE TABLE IF NOT EXISTS shares (
    token TEXT PRIMARY KEY, card TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE, anonymous INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS studies (
    token TEXT PRIMARY KEY, owner TEXT NOT NULL, card TEXT NOT NULL,
    opponent TEXT, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, data TEXT NOT NULL, date TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rounds (
    id TEXT PRIMARY KEY, study TEXT NOT NULL REFERENCES studies(token) ON DELETE CASCADE,
    listener TEXT NOT NULL, position INTEGER NOT NULL, item TEXT NOT NULL, own_side TEXT NOT NULL,
    choice TEXT, UNIQUE(study, listener, position)
);
"""


class Database:
    def __init__(self, path):
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.path = path
        with self.connect() as db:
            db.execute("PRAGMA journal_mode = WAL")
            db.executescript(SCHEMA)
        path.chmod(0o600)

    @contextmanager
    def connect(self, write=False):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        try:
            if write:
                db.execute("BEGIN IMMEDIATE")
            with db:
                yield db
        finally:
            db.close()


def card_row(db, card):
    return db.execute("SELECT * FROM cards WHERE id = ?", (card,)).fetchone()


def results(db, card):
    return [dict(json.loads(row["data"]), id=row["id"]) for row in db.execute(
        "SELECT * FROM results WHERE card = ? AND active = 1", (card,)
    )]
