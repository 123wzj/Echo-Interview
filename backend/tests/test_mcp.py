import json
from types import SimpleNamespace

import httpx
import pytest

from backend.app import mcp


def test_endpoint(monkeypatch):
    for url in [
        "http://example.org",
        "https://example.org:8443",
        "https://example.org?token=x",
        "https://user@example.org/mcp",
    ]:
        with pytest.raises(ValueError):
            mcp.endpoint(url)
    monkeypatch.setattr(
        mcp.socket, "getaddrinfo", lambda *a, **kw: [(0, 0, 0, 0, ("127.0.0.1", 443))]
    )
    with pytest.raises(ValueError):
        mcp.endpoint("https://example.org/mcp")


def test_mcp_json_and_event_stream(monkeypatch):
    cfg = SimpleNamespace(app_env="development")
    url = "https://example.org/mcp"
    monkeypatch.setattr(
        mcp.socket, "getaddrinfo", lambda *a, **kw: [(0, 0, 0, 0, ("1.1.1.1", 443))]
    )
    calls = []
    definition = dict(
        name="search",
        annotations={"readOnlyHint": True},
        inputSchema={"type": "object", "properties": {"query": {"type": "string"}}},
    )

    def rpc(req):
        assert (
            req.url.host == "1.1.1.1"
            and req.headers["host"] == req.extensions["sni_hostname"] == "example.org"
        )
        obj = json.loads(req.content)
        if obj["method"] == "initialize":
            return httpx.Response(
                200,
                json={"id": 1, "result": {"protocolVersion": "2025-06-18"}},
                headers={"Mcp-Session-Id": "sample"},
            )
        assert req.headers["Mcp-Session-Id"] == "sample"
        if obj["method"] == "notifications/initialized":
            return httpx.Response(202)
        if obj["method"] == "tools/list":
            data = json.dumps(
                {
                    "id": 2,
                    "result": {
                        "tools": [definition, dict(definition, name="write", annotations={})]
                    },
                }
            )
            return httpx.Response(
                200,
                text="data: " + data + "\r\n\r\n",
                headers={"Content-Type": "text/event-stream"},
            )
        calls.append(obj["params"])
        return httpx.Response(
            200, json={"id": 3, "result": {"content": [{"type": "text", "text": "sample"}]}}
        )

    client = httpx.Client
    monkeypatch.setattr(
        mcp.httpx, "Client", lambda **kwargs: client(transport=httpx.MockTransport(rpc), **kwargs)
    )
    (tool,) = mcp.exchange(cfg, url)
    assert tool["uses_query"] and tool["tool"] == "search"
    assert mcp.exchange(cfg, url, tool, "岗位") == "sample"
    definition["description"] = "changed"
    with pytest.raises(ValueError):
        mcp.exchange(cfg, url, tool, "岗位")
    assert calls == [dict(name="search", arguments={"query": "岗位"})]
