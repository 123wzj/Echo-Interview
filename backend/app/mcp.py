"""Small read-only MCP client for public HTTPS servers, JSON and SSE replies."""

import ipaddress
import json
import re
import socket
from hashlib import sha256
from time import monotonic
from urllib.parse import urlsplit

import httpx


def endpoint(url):
    parts = urlsplit(url)
    if (
        parts.scheme != "https"
        or parts.port not in (None, 443)
        or not parts.hostname
        or parts.username is not None
        or parts.password is not None
        or parts.query
        or parts.fragment
        or not re.fullmatch(r"[A-Za-z0-9.-]+(?::443)?", parts.netloc)
    ):
        raise ValueError
    addresses = socket.getaddrinfo(parts.hostname, 443, type=socket.SOCK_STREAM)
    ips = [ipaddress.ip_address(str(row[4][0])) for row in addresses]
    if not ips or any(
        not ip.is_global or ip.is_multicast or ip.is_reserved or ip.is_loopback or ip.is_link_local
        for ip in ips
    ):
        raise ValueError
    # Pin the validated address for this operation, preserving TLS hostname verification.
    return httpx.URL(url).copy_with(host=str(ips[0])), parts.hostname


def eligible(t):
    schema = t.get("inputSchema", {})
    required = schema.get("required", [])
    props = schema.get("properties", {})
    return (
        re.fullmatch(r"[a-zA-Z0-9_.-]{1,80}", t.get("name", ""))
        and t.get("annotations", {}).get("readOnlyHint") is True
        and schema.get("type") == "object"
        and isinstance(props, dict)
        and not set(required) - {"query"}
        and ("query" not in props or props["query"].get("type") == "string")
    )


def exchange(cfg, url, selected=None, query=""):
    if cfg.app_env == "test":
        raise ValueError
    target, host = endpoint(url)
    headers = {"Host": host, "Accept": "application/json, text/event-stream"}
    deadline = monotonic() + 22
    with httpx.Client(timeout=7, trust_env=False, follow_redirects=False) as client:

        def rpc(method, seq, params):
            data = {"jsonrpc": "2.0", "method": method, "params": params}
            if seq:
                data["id"] = seq
            with client.stream(
                "POST", target, headers=headers, json=data, extensions={"sni_hostname": host}
            ) as res:
                res.raise_for_status()
                if seq == 1 and "mcp-session-id" in res.headers:
                    headers["Mcp-Session-Id"] = res.headers["mcp-session-id"]
                if not seq:
                    return {}
                sse = res.headers.get("content-type", "").startswith("text/event-stream")
                body = ""
                total = 0
                for chunk in res.iter_text():
                    total += len(chunk)
                    if total > 500000 or monotonic() > deadline:
                        raise ValueError
                    body += chunk
                    if sse:
                        body = body.replace("\r\n", "\n")
                        while "\n\n" in body:
                            block, body = body.split("\n\n", 1)
                            raw = "\n".join(
                                line[5:].strip()
                                for line in block.splitlines()
                                if line.startswith("data:")
                            )
                            if raw:
                                event = json.loads(raw)
                                if event.get("id") == seq:
                                    return event["result"]
                obj = json.loads(body)
                if obj.get("id") != seq:
                    raise ValueError
                return obj["result"]

        init = rpc(
            "initialize",
            1,
            {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": "echo", "version": "1.0"},
            },
        )
        version = init["protocolVersion"]
        if version not in {"2025-03-26", "2025-06-18", "2025-11-25"}:
            raise ValueError
        headers["MCP-Protocol-Version"] = version
        rpc("notifications/initialized", 0, {})
        tools = []
        for item in rpc("tools/list", 2, {})["tools"][:100]:
            if eligible(item):
                tools.append(
                    dict(
                        tool=item["name"],
                        signature=sha256(json.dumps(item, sort_keys=True).encode()).hexdigest(),
                        uses_query="query" in item["inputSchema"].get("properties", {}),
                    )
                )
        if not selected:
            return tools
        match = next(
            (
                t
                for t in tools
                if t["tool"] == selected["tool"] and t["signature"] == selected["signature"]
            ),
            None,
        )
        if not match:
            raise ValueError
        result = rpc(
            "tools/call",
            3,
            {"name": match["tool"], "arguments": {"query": query} if match["uses_query"] else {}},
        )
        if result.get("isError"):
            raise ValueError
        return "\n".join(x["text"] for x in result["content"] if x["type"] == "text")[:2000]
