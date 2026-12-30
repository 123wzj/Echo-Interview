import sqlite3
from contextlib import contextmanager
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parents[1] / "migrations"


@contextmanager
def connect(path: Path):
    conn = sqlite3.connect(path, timeout=5)
    try:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys=ON")
        with conn:
            yield conn
    finally:
        conn.close()


def migrate(path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with connect(path) as db:
        db.execute("PRAGMA journal_mode=WAL")
        current = db.execute("PRAGMA user_version").fetchone()[0]
        scripts = sorted(MIGRATIONS.glob("[0-9][0-9][0-9]_*.sql"))
        if current > len(scripts):
            raise RuntimeError("Database schema is newer than the application")
        for version, file in enumerate(scripts, 1):
            if int(file.name[:3]) != version:
                raise RuntimeError("Unexpected migration sequence")
            if version > current:
                sql = file.read_text(encoding="utf-8")
                db.executescript(
                    f"BEGIN IMMEDIATE;\n{sql}\nPRAGMA user_version={version};\nCOMMIT;"
                )
