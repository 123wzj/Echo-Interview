import json
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from backend.app.config import Settings
from backend.app.main import create_app
from backend.app.providers import Models, ProviderError


@pytest.fixture
def cfg(tmp_path):
    return Settings(
        _env_file=None,
        app_env="test",
        sqlite_path=tmp_path / "app.sqlite3",
        log_dir=tmp_path / "logs",
        otel_traces_exporter="none",
        llm_provider="openai",
        llm_base_url="https://chat.invalid/v1",
        llm_api_key=SecretStr("test-only"),
        llm_model="chat",
        embedding_provider="siliconflow",
        embedding_model="embed",
        reranker_provider="siliconflow",
        reranker_model="rank",
        siliconflow_base_url="https://vector.invalid/v1",
        siliconflow_api_key=SecretStr("vector-only"),
    )


def test_cloud_adapters(cfg):
    def send(req):
        body = json.loads(req.content)
        if req.url.path.endswith("/chat/completions"):
            assert req.headers["authorization"] == "Bearer test-only"
            assert "PRIVATE" in body["messages"][1]["content"]
            output = json.dumps({"finding": "ok", "suggestion": "add context"})
            return httpx.Response(200, json={"choices": [{"message": {"content": output}}]})
        assert req.headers["authorization"] == "Bearer vector-only"
        if req.url.path.endswith("/embeddings"):
            assert body["input"] == ["query", "first", "second"]
            return httpx.Response(
                200,
                json={
                    "data": [
                        {"index": 2, "embedding": [1.0, 0.0]},
                        {"index": 0, "embedding": [1.0, 0.0]},
                        {"index": 1, "embedding": [0.0, 1.0]},
                    ]
                },
            )
        assert req.url.path == "/v1/rerank" and body["documents"] == ["second", "first"]
        return httpx.Response(200, json={"results": [{"index": 1}, {"index": 0}]})

    models = Models(cfg, httpx.MockTransport(send))
    assert models.evaluate("q", "PRIVATE").evidence == "PRIVATE"
    assert models.search("query", ["first", "second"]) == [0, 1]


def test_no_egress_and_duplicate_prevention(cfg, monkeypatch):
    app = create_app(cfg)
    payload = {
        "prompt": "q",
        "title": "t",
        "answer": "PRIVATE",
        "use_ai": True,
        "request_id": str(uuid4()),
    }
    with TestClient(app) as client:
        assert client.get("/api/health").json()["chat_configured"]
        assert client.post("/api/reviews", json=payload).status_code == 502
        assert client.get("/api/reviews").json() == []
        assert (
            client.post("/api/topics/search", json={"query": "q", "documents": ["d"]}).status_code
            == 502
        )
        calls = []

        def complete(self, system, content):
            calls.append(content)
            return '{"finding":"x","suggestion":"y"}'

        monkeypatch.setattr(Models, "chat", complete)
        row = client.post("/api/reviews", json=payload).json()
        assert row["policy_version"] == "ai-review-v1"
        assert client.post("/api/reviews", json=payload).json() == row
        assert len(calls) == 1
    assert "PRIVATE" not in (cfg.log_dir / "events.jsonl").read_text()


@pytest.mark.parametrize(
    "status,data",
    [
        (401, {"message": "PRIVATE"}),
        (200, {}),
        (200, {"choices": [{"message": {"content": "not JSON"}}]}),
    ],
)
def test_invalid_response(cfg, status, data):
    models = Models(cfg, httpx.MockTransport(lambda req: httpx.Response(status, json=data)))
    with pytest.raises(ProviderError) as error:
        models.evaluate("q", "answer")
    assert "PRIVATE" not in str(error.value)
