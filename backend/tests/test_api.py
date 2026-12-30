import json
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from backend.app.config import ROOT, Settings
from backend.app.db import connect, migrate
from backend.app.main import create_app, current_user


@pytest.fixture
def cfg(tmp_path):
    return Settings(
        _env_file=None,
        app_env="test",
        sqlite_path=tmp_path / "test.sqlite3",
        log_dir=tmp_path / "logs",
        chroma_dir=tmp_path / "chroma",
        upload_dir=tmp_path / "uploads",
        otel_traces_exporter="none",
        log_level="INFO",
    )


@pytest.fixture
def payload():
    return {
        "title": "PRIVATE_TITLE",
        "prompt": "PRIVATE_QUESTION",
        "answer": "PRIVATE_ANSWER",
        "request_id": str(uuid4()),
    }


def test_migration_replay_and_persistence(cfg, payload):
    migrate(cfg.sqlite_path)
    with TestClient(create_app(cfg)) as client:
        assert client.get("/api/health").json()["schema"] == 1
        row = client.post("/api/reviews", json=payload).json()
        assert row["evidence"] == payload["answer"]
        assert client.post("/api/reviews", json=payload).json() == row
        assert client.post("/api/reviews", json={**payload, "title": "changed"}).status_code == 409
    with TestClient(create_app(cfg)) as client:
        assert client.get("/api/reviews").json() == [row]
        assert client.delete("/api/reviews/" + row["id"]).status_code == 204
    with connect(cfg.sqlite_path) as db:
        assert db.execute("pragma journal_mode").fetchone()[0] == "wal"
        assert not db.execute("pragma foreign_key_check").fetchall()
        assert db.execute("SELECT count(*) FROM observations").fetchone()[0] == 0


def test_isolation(cfg, payload):
    app = create_app(cfg)
    with TestClient(app) as client:
        row = client.post("/api/reviews", json=payload).json()
        app.dependency_overrides[current_user] = lambda: "other"
        assert client.get("/api/reviews").json() == []
        assert client.delete("/api/reviews/" + row["id"]).status_code == 404
        assert (
            client.post("/api/reviews", json={**payload, "owner_id": "local-demo"}).status_code
            == 422
        )
        assert client.post("/api/reviews", json=payload).json()["id"] != row["id"]


def test_trace_with_redaction(cfg, payload):
    tid = uuid4().hex
    with TestClient(create_app(cfg)) as client:
        r = client.post(
            "/api/reviews?secret=PRIVATE_PARAM",
            json=payload,
            headers={
                "traceparent": f"00-{tid}-1111111111111111-01",
                "Authorization": "PRIVATE_TOKEN",
            },
        )
        assert r.headers["x-trace-id"] == r.json()["trace_id"] == tid
        bad = client.post("/api/reviews", json={**payload, "answer": "   "})
        assert bad.status_code == 422 and "PRIVATE" not in bad.text
    data = (cfg.log_dir / "events.jsonl").read_text()
    assert "PRIVATE" not in data
    records = [json.loads(s) for s in data.splitlines()]
    rows = {r["event"]: r for r in records if r["trace_id"] == tid}
    assert rows["http.request"]["parent_id"] == "1111111111111111"
    for k in ("coach.evaluate", "sqlite.save"):
        assert rows[k]["parent_id"] == rows["http.request"]["span_id"]


def test_settings_fail_closed(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_example_and_env_precedence(monkeypatch):
    monkeypatch.setenv("LOG_LEVEL", "WARNING")
    settings = Settings(_env_file=ROOT / ".env.example")
    assert settings.log_level == "WARNING"
    assert settings.anonymized_telemetry is False
    with pytest.raises(ValidationError):
        Settings(anonymized_telemetry=True, _env_file=None)
