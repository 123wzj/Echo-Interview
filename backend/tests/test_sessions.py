import json
from io import BytesIO
from uuid import uuid4

import httpx
import pytest
from docx import Document
from fastapi.testclient import TestClient
from pypdf import PdfWriter

from backend.app import agent
from backend.app.config import Settings
from backend.app.main import create_app, current_user
from backend.app.providers import Models, ProviderError


@pytest.fixture
def client(tmp_path):
    cfg = Settings(
        _env_file=None,
        app_env="test",
        sqlite_path=tmp_path / "test.sqlite3",
        chroma_dir=tmp_path / "chroma",
        log_dir=tmp_path / "logs",
        search_provider="tavily",
        search_api_key="test-only",
        llm_provider="openai",
        llm_base_url="https://example.invalid",
        llm_model="test",
        llm_api_key="test-only",
    )
    with TestClient(create_app(cfg)) as c:
        yield c


def create(c, kind="review", **kwargs):
    data = dict(kind=kind, title="测试场次", request_id=str(uuid4()), **kwargs)
    response = c.post("/api/sessions", json=data)
    assert response.status_code == 200, response.text
    assert c.post("/api/sessions", json=data).json() == response.json()
    return response.json()


def act(c, s, op, **params):
    response = c.post(
        "/api/sessions/" + s["id"] + "/actions", json=dict(revision=s["revision"], op=op, **params)
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_ingest_and_correct(client):
    text = "通过一面\n"
    for i in range(12):
        text += f"{i + 1}. 缓存如何更新？\n"
        if i < 10:
            text += "答：过期就能立即更新\n"
        if i < 4:
            text += "追问：失败呢？\n【第 2 页】\n补答：内部线索\n"
    upload = client.post("/api/documents", files={"file": ("interview.md", text.encode())})
    s = create(client, text=upload.json()["text"], receipts=[upload.json()["receipt"]])
    path = "/api/sessions/" + s["id"]
    assert len(s["items"]) == 12 and s["result"] == "通过"
    assert client.get("/api/sessions").json()[0]["follow_count"] == 4
    assert s["items"][1]["answer"].endswith("内部线索")
    s["items"][3]["uncertain"] = True
    s = act(client, s, "correct", items=s["items"], result="通过")
    report = act(client, s, "report", items=s["items"], result=s["result"])
    assert report["items"][3]["grade"] == "待核对"
    assert report["items"][-1]["grade"] == "未记录"
    assert "TTL" in report["items"][2]["reference"]
    assert (
        client.post(
            path + "/actions", json={"revision": s["revision"], "op": "report", "items": s["items"]}
        ).status_code
        == 409
    )
    v2 = act(client, report, "retry", index=2, items=[dict(s["items"][2], answer="删除失败重试")])
    assert v2["report_version"] == 2 and v2["items"][1] == report["items"][1]
    assert v2["items"][2]["quote"] == "删除失败重试"
    assert client.get(path + "/reports/1").json()["items"] == report["items"]
    assert client.get(path + "/reports/2").json()["items"] == v2["items"]
    trace = client.get(path + "/trace")
    assert trace.json()[0]["trace_id"] == upload.headers["x-trace-id"]
    assert "内部线索" not in trace.text and "TTL" not in trace.text
    assert len([e for e in trace.json() if e["question_no"] == 3 and e["name"] == "逐题复盘"]) == 2
    client.app.dependency_overrides[current_user] = lambda: "another"
    assert client.get(path + "/reports/1").status_code == 404
    assert client.get(path + "/trace").status_code == client.delete(path).status_code == 404
    assert client.get("/api/sessions").json() == []
    client.app.dependency_overrides.clear()
    assert client.delete(path).status_code == 200
    assert client.get(path + "/trace").status_code == 404


def test_file_validation(client):
    doc = Document()
    table = doc.add_table(rows=1, cols=2)
    table.cell(0, 0).text = "如何验证"
    table.cell(0, 1).text = "回归测试"
    raw = BytesIO()
    doc.save(raw)
    text = client.post("/api/documents", files={"file": ("record.docx", raw.getvalue())}).json()[
        "text"
    ]
    assert "答：回归测试" in text
    pdf = PdfWriter()
    pdf.add_blank_page(100, 100)
    data = BytesIO()
    pdf.write(data)
    for name, body, status in [
        ("blank.pdf", data.getvalue(), 422),
        ("bad.exe", b"zzz", 415),
        ("a.txt", b"\0", 422),
        ("bad.docx", b"bad", 422),
        ("a.md", b"x" * 80001, 413),
    ]:
        assert client.post("/api/documents", files={"file": (name, body)}).status_code == status


def mock_session(client, **kwargs):
    return create(
        client,
        "mock",
        role="后端",
        company="云杉",
        round="技术一面",
        jd="熟悉异步编程",
        resume="## 项目经历\n### 问答平台\n负责 RAG 向量检索，优化延迟。\n### 交易系统\n使用 Redis 缓存订单，内部线索。",
        **kwargs,
    )


@pytest.mark.parametrize("by_role", [True, False])
def test_mock_web_resume_draft(client, monkeypatch, by_role):
    queries = []

    def respond(req):
        queries.append(json.loads(req.content)["query"])
        assert str(req.url) == "https://api.tavily.com/search"
        source = dict(url="https://example.org/a", title="一面面经", content="缓存更新失败如何处理")
        return httpx.Response(
            200, json={"results": [source, source, dict(source, url="file:///abc")]}
        )

    monkeypatch.setattr(Models, "_post", transport_post(respond))
    s = mock_session(client, by_role=by_role, online=True)
    assert len(queries) == 1 and "内部线索" not in queries[0] and ("云杉" in queries[0]) != by_role
    assert len(s["sources"]) == 1 and len(s["projects"]) == 2
    s = act(client, s, "generate", projects=s["projects"], selected=[0])
    assert len(s["items"]) == 10 and all(q["reference"] for q in s["items"])
    assert "向量召回" in s["items"][0]["prompt"] and "交易系统" not in s["items"][0]["reason"]
    assert "交易系统" in s["items"][2]["prompt"] and s["items"][3]["url"].startswith("https:")
    s = act(client, s, "reveal", index=3)
    s = act(client, s, "start")
    items = [
        dict(
            prompt=x["prompt"], answer="降了30%" if i < 6 else "", skipped=i in (6, 7), seen=i == 0
        )
        for i, x in enumerate(s["items"])
    ]
    s = act(client, s, "draft", items=items)
    saved = client.get("/api/sessions/" + s["id"]).json()["items"]
    assert saved[0]["seen"] and saved[3]["seen"] and saved[6]["skipped"]
    s = act(client, s, "follow")
    assert "基线" in s["items"][0]["follow"]
    s = act(client, s, "report", items=items)
    assert s["status"] == "已完成" and s["items"][7]["grade"] == "未作答"
    s = act(client, s, "mark", flag="weak")
    assert s["items"][0]["weak"]
    assert "内部线索" not in client.get("/api/sessions/" + s["id"] + "/trace").text


def transport_post(handler):
    original = Models._post

    def post(self, *args):
        self.transport = httpx.MockTransport(handler)
        return original(self, *args)

    return post


SAMPLE_ANSWER = "我会固定并发和请求样本，分别运行新旧版本，比较相同时间窗口下的尾延迟和错误率，再通过重复压测排除缓存预热造成的波动。"


def test_model_retry_and_fallback(client, monkeypatch):
    s = mock_session(client, online=True)
    assert s["search_error"]
    s = act(client, s, "generate", projects=s["projects"], ai=True)
    assert s["warning"]
    calls = []

    def chat(self, system, content):
        data = json.loads(content)
        if "items" in data:
            return json.dumps({"summary": "第 1 题的依据充分"})
        calls.append(data["prompt"])
        if len(calls) == 2:
            raise ProviderError()
        return json.dumps(
            dict(
                grade="可改进",
                quote="回答",
                finding="缺证据",
                suggestion="补证据",
                reference=SAMPLE_ANSWER,
                probe="如何验证",
            )
        )

    monkeypatch.setattr(Models, "chat", chat)
    monkeypatch.setattr(
        Models, "tool_chat", lambda self, system, content, *_: chat(self, system, content)
    )
    s = create(client, text="问：一？\n答：回答\n问：二？\n答：回答")
    s = act(client, s, "report", items=s["items"], ai=True)
    assert s["status"] == "部分失败" and s["items"][0]["method"] == "AI 复盘"
    s = act(client, s, "retry_failed", ai=True)
    assert calls == ["一？", "二？", "二？"]
    assert s["status"] == "已完成" and s["summary"].startswith("第 1 题")
    assert client.get("/api/sessions").json()[0]["errors"] > 0


def test_model_grounding(client, monkeypatch):
    def chat(self, system, content):
        obj = json.loads(content)
        if "lines" in obj:
            return json.dumps(dict(items=[dict(question=[1], answer=[2], uncertain=False)]))
        if "slots" in obj:
            return json.dumps(
                dict(
                    items=[
                        dict(prompt=t["prompt"], reference=SAMPLE_ANSWER, probe="追问")
                        for t in obj["slots"]
                    ]
                )
            )
        return json.dumps(
            dict(
                grade="表现好",
                quote="虚构",
                finding="说明",
                suggestion="证据",
                reference=SAMPLE_ANSWER,
                probe="追问",
            )
        )

    monkeypatch.setattr(Models, "chat", chat)
    monkeypatch.setattr(
        Models, "tool_chat", lambda self, system, content, *_: chat(self, system, content)
    )
    s = create(client, text="问：如何验证？\n答：看日志", ai=True)
    assert not s["warning"]
    s = act(client, s, "report", ai=True, items=s["items"])
    assert s["status"] == "部分失败" and "虚构" not in str(s)
    s = mock_session(client, focus="项目深挖", difficulty="深入")
    s = act(client, s, "generate", projects=s["projects"], ai=True)
    assert sum(x["source"] == "简历深挖" for x in s["items"]) == 8
    assert s["items"][0]["reference"] == SAMPLE_ANSWER
    assert "内部线索" not in agent.project_context(s["resume"], "问答平台")


def test_one_invalid_slot_does_not_replace_valid_project_questions(client, monkeypatch):
    def chat(self, system, content):
        rows = [
            dict(prompt=t["prompt"], reference=SAMPLE_ANSWER, probe="请补充实例")
            for t in json.loads(content)["slots"]
        ]
        rows[2]["prompt"] = "没有引用项目名"
        return json.dumps({"items": rows})

    monkeypatch.setattr(Models, "chat", chat)
    monkeypatch.setattr(
        Models, "tool_chat", lambda self, system, content, *_: chat(self, system, content)
    )
    s = mock_session(client)
    s = act(client, s, "generate", projects=s["projects"], ai=True)
    assert sum(q["generator"] == "AI 生成" for q in s["items"]) == 9
    assert "交易系统" in s["items"][2]["prompt"]
    assert s["items"][2]["generator"] == "本地模板"
    assert s["items"][0]["reference"] == SAMPLE_ANSWER
    s = act(
        client,
        s,
        "reorder",
        items=[
            {"question_id": q["question_id"], "prompt": q["prompt"]} for q in reversed(s["items"])
        ],
    )
    assert s["items"][7]["generator"] == "本地模板"


def test_reference_answer_is_a_spoken_paragraph():
    with pytest.raises(ValueError):
        agent.reference({"reference": "先说原理，再举例"})
    with pytest.raises(ValueError):
        agent.reference({"reference": "评分要点：" + SAMPLE_ANSWER})
    assert (
        agent.reference({"reference": SAMPLE_ANSWER + "\n再观察成本变化。"})
        == SAMPLE_ANSWER + " 再观察成本变化。"
    )


def test_resume_revisions_and_private_data(client):
    def post(path, **body):
        return client.post("/api/" + path, json=body)

    first = post("resumes", title="后端", body="第一版").json()
    path = "/api/resumes/" + first["id"]
    second = dict(id=first["id"], version=1, title="后端", body="第二版")
    assert post("resumes", **second).json()["version"] == 2
    assert post("resumes", **second).status_code == 409
    assert client.get(path + "/1").json()["body"] == "第一版"
    assert client.delete(path + "?version=1").status_code == 409
    assert post("memories", kind="面试偏好", body="先聊项目").is_success
    skill = post("capabilities", kind="skill", stage="review", name="依据", body="引用原答").json()
    assert post("capabilities/builtin/read_job", enabled=False).is_success
    client.app.dependency_overrides[current_user] = lambda: "other"
    assert client.get("/api/memories").json() == client.get("/api/resumes").json() == []
    assert client.get(path + "/1").status_code == 404
    assert client.delete(path + "?version=2").status_code == 409
    catalog = client.get("/api/capabilities").json()
    assert not catalog["extensions"] and all(t["enabled"] for t in catalog["builtins"])
    target = "/api/capabilities/" + skill["id"] + "?revision=1"
    assert client.delete(target).status_code == 409
    client.app.dependency_overrides.clear()
    assert client.delete(target).is_success
    assert client.delete(path + "?version=2").is_success
    assert client.get("/api/resumes").json() == []


def test_memory_lifecycle(client, monkeypatch):
    def chat(self, system, content):
        if "items" in json.loads(content):
            return json.dumps({"summary": "第 1 题可改进"})
        return json.dumps(
            dict(
                grade="可改进",
                quote="回答",
                finding="没有给出验证方法",
                suggestion="补证据",
                reference=SAMPLE_ANSWER,
                probe="如何验证",
            )
        )

    monkeypatch.setattr(Models, "chat", chat)
    s = create(client, text="问：一？\n答：回答\n问：二？\n答：回答")
    s = act(client, s, "report", items=s["items"], ai=True)
    path = "/api/memories"
    rows = client.get(path).json()
    assert len(rows) == 2 and all(r["status"] == "active" and r["quote"] == "回答" for r in rows)
    key = next(r["id"] for r in rows if r["number"] == 1)
    update = dict(id=key, kind="能力观察", revision=1, body="压测要对照", status="active")
    assert client.post(path, json=update).is_success
    assert client.post(path, json=update).status_code == 409
    assert client.post(path, json=dict(update, status="paused", revision=2)).is_success
    assert client.delete(path + "/" + key + "?revision=3").is_success
    s = act(client, s, "retry", index=0, ai=True)
    assert [r["number"] for r in client.get(path).json()] == [2]
    assert client.delete("/api/sessions/" + s["id"]).is_success
    assert not client.get(path).json()


def test_model_calls_scoped_tools(client, monkeypatch):
    path = "/api/capabilities"
    skill = dict(kind="skill", stage="generate", name="项目", body="强调技术选型")
    key = client.post(path, json=skill).json()["id"]
    edited = dict(skill, id=key, revision=1, enabled=False)
    assert client.post(path, json=edited).is_success
    assert client.post(path, json=edited).status_code == 409
    assert client.post(path, json=dict(skill, name="组卷", body="询问压测")).is_success
    assert client.post(
        path, json=dict(skill, name="评价", stage="review", body="复盘专用")
    ).is_success
    assert client.post(
        path, json=dict(skill, name="长指令", body="一" * 4000, stage="review")
    ).is_success
    assert (
        client.post(
            path, json=dict(skill, name="超长指令", body="二" * 2000, stage="review")
        ).status_code
        == 422
    )
    assert client.post(path + "/builtin/read_projects", json={"enabled": False}).is_success
    m = "/api/memories"

    def insert(body):
        return client.post(m, json=dict(kind="项目事实", body=body)).json()["id"]

    chosen = insert("优先吞吐量 x@example.org")
    old = insert("旧版记忆")
    insert("未选记忆")
    assert client.post(m, json=dict(id=old, revision=1, kind="项目事实", body="新记忆")).is_success
    requests = []

    def respond(req):
        payload = json.loads(req.content)
        requests.append(payload)
        if len(requests) == 1:
            msg = dict(
                tool_calls=[
                    dict(id=str(i), type="function", function=dict(name=name, arguments=args))
                    for i, (name, args) in enumerate(
                        [
                            ("read_memory", "{}"),
                            ("read_projects", "{}"),
                            ("read_job", '{"id":1}'),
                            ("read_memory", "{}"),
                        ]
                    )
                ]
            )
        else:
            slots = json.loads(payload["messages"][1]["content"])["slots"]
            msg = dict(
                content=json.dumps(
                    {
                        "items": [
                            dict(prompt=x["prompt"], reference=SAMPLE_ANSWER, probe="追问")
                            for x in slots
                        ]
                    }
                )
            )
        return httpx.Response(
            200, json={"choices": [{"message": msg}], "usage": {"total_tokens": 12}}
        )

    monkeypatch.setattr(Models, "_post", transport_post(respond))
    s = mock_session(client)
    s = act(
        client,
        s,
        "generate",
        ai=True,
        projects=s["projects"],
        memory_ids=[chosen + "@1", old + "@1"],
        auto_memory=False,
    )
    assert s["items"][0]["generator"] == "AI 生成"
    first, second = requests
    assert {x["function"]["name"] for x in first["tools"]} == {"read_job", "read_memory"}
    assert (
        "询问压测" in str(first)
        and "强调技术选型" not in str(first)
        and "复盘专用" not in str(first)
    )
    outputs = [x["content"] for x in second["messages"] if x["role"] == "tool"]
    assert "优先吞吐量" in outputs[0] and all(
        x not in outputs[0] for x in ("x@example", "新记忆", "未选记忆")
    )
    assert outputs[1:] == ["拒绝调用", "拒绝调用", "重复调用已跳过"]
    trace = client.get("/api/sessions/" + s["id"] + "/trace")
    assert "优先吞吐量" not in trace.text and "询问压测" not in trace.text
    assert any(x["name"] == "模型工具调用" and x["status"] == "降级" for x in trace.json())
    assert any(x["tokens"] == 24 for x in trace.json())


def test_mcp_registration(client, monkeypatch):
    from backend.app import mcp

    path = "/api/capabilities"
    url = "https://example.org/mcp"
    assert client.post(path + "/discover", json={"url": url}).status_code == 422
    called = []

    def exchange(cfg, endpoint, selected=None, query=""):
        if not selected:
            return [dict(tool="find", signature="v1", uses_query=True)]
        called.append(query)
        return "网络面经"

    monkeypatch.setattr(mcp, "exchange", exchange)
    item = dict(kind="mcp", stage="generate", body=url, name="查询", tool="find", signature="v1")
    assert client.post(path, json=dict(item, signature="v2")).status_code == 409
    key = client.post(path, json=item).json()["id"]

    def model(self, system, content, tools, invoke):
        assert invoke("mcp_" + key, {"query": "secret"}) == "拒绝调用"
        assert "网络面经" in invoke("mcp_" + key, {})
        raise ProviderError()

    monkeypatch.setattr(Models, "tool_chat", model)
    s = mock_session(client)
    act(client, s, "generate", projects=s["projects"], ai=True, mcp_ids=[key + "@1"])
    assert called == [s["query"]] and "内部线索" not in called[0]


def test_follow_tool_boundary_and_seen_answers(client, monkeypatch):
    def search(req):
        data = [
            dict(url=f"https://example.org/{i}", title=title, content=title)
            for i, title in enumerate(["勾选的公开面经", "其他来源"])
        ]
        return httpx.Response(200, json={"results": data})

    monkeypatch.setattr(Models, "_post", transport_post(search))
    s = mock_session(client, online=True)

    def tools(self, system, content, specs, invoke):
        payload = json.loads(content)
        assert "异步编程" in invoke("read_job", {})
        project = invoke("read_projects", {})
        assert "向量检索" in project and "内部线索" not in project
        if "slots" in payload:
            assert json.loads(invoke("read_sources", {})) == ["勾选的公开面经"]
            return json.dumps(
                dict(
                    items=[
                        dict(prompt=x["prompt"], reference=SAMPLE_ANSWER, probe="验证？")
                        for x in payload["slots"]
                    ]
                )
            )
        assert {x["function"]["name"] for x in specs} == {"read_job", "read_projects"}
        assert "reference" not in payload
        assert invoke("read_memory", {}) == "拒绝调用"
        return json.dumps(
            dict(probe="对照组呢？" if payload["prior_questions"] else "原始指标呢？")
        )

    def chat(self, system, content):
        if "items" in json.loads(content):
            return json.dumps({"summary": "第 2 题需要基线"})
        return json.dumps(
            dict(
                grade="可改进",
                quote="优化",
                finding="缺基线",
                suggestion="给出对照",
                reference=SAMPLE_ANSWER,
                probe="基线？",
            )
        )

    monkeypatch.setattr(Models, "tool_chat", tools)
    monkeypatch.setattr(Models, "chat", chat)
    s = act(client, s, "generate", ai=True, projects=s["projects"][:1], selected=[0])
    s = act(client, s, "reveal", index=0)
    s = act(client, s, "start")
    items = [
        dict(prompt=x["prompt"], answer="优化" if i < 2 else "") for i, x in enumerate(s["items"])
    ]
    s = act(client, s, "draft", items=items)
    for _ in range(2):
        s = act(client, s, "follow", index=0, ai=True, memory_ids=["other@1"])
    assert s["items"][0]["follow"] == "原始指标呢？\n对照组呢？"
    s = act(client, s, "report", items=items, ai=True)
    assert s["items"][0]["seen"] and s["items"][0]["grade"] == "可改进"
    assert [x["number"] for x in client.get("/api/memories").json()] == [2]
    s = act(client, s, "retry", index=1, ai=False)
    assert not client.get("/api/memories").json()


def test_company_bank(client):
    path = "/api/experiences"
    doc = dict(
        title="云杉春招",
        original="## 技术一面\n1. Redis 如何更新？\n答：删除缓存\n追问：删除失败？\n## 技术二面\n- 限流算法\n## 综合面\n1. 团队冲突怎么处理？\n2. redis 如何更新?",
    )
    rows = client.post(path + "/preview", json=doc).json()
    assert [r["round"] for r in rows] == ["技术一面", "技术二面", "综合面", "综合面"]
    assert rows[0]["follow"] == "删除失败？" and rows[0]["answer"] == "删除缓存"
    data = dict(**doc, rows=rows, company="云杉", role="后端")
    saved = client.post(path, json=data).json()
    assert saved["added"] == 3
    assert client.post(path, json=data).json()["duplicate"]
    assert client.post(path, json=dict(data, company="晓风")).json()["added"] == 0
    before, after = client.get(path).json()
    assert before["rows"][0]["question"] == after["rows"][3]["question"]
    qid = after["rows"][0]["question"]
    s = mock_session(client)
    s = act(client, s, "generate", bank_ids=[qid], projects=s["projects"])
    assert "Redis" in s["items"][0]["prompt"]
    url = path + "/" + saved["id"]
    assert client.get(url).json()["original"] == doc["original"]
    client.app.dependency_overrides[current_user] = lambda: "another"
    assert not client.get(path).json()
    assert client.get(url).status_code == client.delete(url).status_code == 404
    client.app.dependency_overrides.clear()
    assert client.delete(url).is_success
    assert len(client.get(path).json()) == 1
    assert client.delete(path + "/" + before["id"]).is_success
    assert not client.get(path).json()


def test_profile_routing_and_accounting(client, monkeypatch):
    url = "/api/profiles"
    profile = client.get(url).json()
    assert profile["default_model"] == "test"
    custom = dict(
        model="custom-model",
        prompt="检查吞吐量",
        disabled=["read_projects"],
        input_rate=10,
        output_rate=40,
    )
    assert client.post(url + "/interviewer", json=custom).json()["revision"] == 1
    assert client.post(url + "/interviewer", json=custom).status_code == 409
    assert client.post(url + "/coach", json=dict(model="review-model", evidence=True)).is_success
    payloads = []

    def respond(req):
        p = json.loads(req.content)
        payloads.append(p)
        data = json.loads(p["messages"][1]["content"])
        if "slots" in data:
            msg = dict(
                items=[
                    dict(prompt=x["prompt"], probe="细节", reference=SAMPLE_ANSWER)
                    for x in data["slots"]
                ]
            )
        elif "items" in data:
            msg = dict(summary="第 1 题分析")
        else:
            msg = dict(
                grade="可改进",
                quote="原答",
                memory="技术验证缺少对照",
                finding="缺证明",
                suggestion="补充",
                reference=SAMPLE_ANSWER,
                probe="如何验证",
            )
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": json.dumps(msg)}}],
                "usage": {"prompt_tokens": 100, "completion_tokens": 25, "total_tokens": 125},
            },
        )

    monkeypatch.setattr(Models, "_post", transport_post(respond))
    s = mock_session(client)
    s = act(client, s, "generate", ai=True, projects=s["projects"])
    assert payloads[0]["model"] == "custom-model" and "检查吞吐量" in str(payloads[0])
    assert "read_projects" not in str(payloads[0]["tools"])
    trace = client.get("/api/sessions/" + s["id"] + "/trace")
    detail = next(e["detail"] for e in trace.json() if e["name"] == "批量出题与参考答案")
    assert detail["calls"][0]["cost"] == pytest.approx(0.002) and detail["context"]["slots"] > 0
    assert "检查吞吐量" not in trace.text and "问答平台" not in trace.text
    s = create(client, text="问：测试？\n答：原答")
    act(client, s, "report", ai=True, items=s["items"])
    assert payloads[1]["model"] == payloads[2]["model"] == "review-model"
    assert "read_evidence" in str(payloads[1]["tools"])
    row = client.get("/api/memories").json()[0]
    assert row["created"] and row["status"] == "active" and row["body"] == "技术验证缺少对照"
    client.app.dependency_overrides[current_user] = lambda: "other"
    assert not client.get(url).json()["interviewer"]["model"]


def test_long_dialogue_and_revisions(client, monkeypatch):
    calls = []

    def tools(self, system, content, *args):
        data = json.loads(content)
        calls.append(data)
        return json.dumps(dict(probe=f"第{len(calls)}个细节？"))

    def chat(self, system, content):
        data = json.loads(content)
        if "items" in data:
            return json.dumps(dict(summary="第 1 题建议"))
        assert len(data["follow"]) == 7
        return json.dumps(
            dict(
                grade="可改进",
                quote="补答7",
                finding="没有量化",
                suggestion="给出样本",
                reference=SAMPLE_ANSWER,
                probe="怎么做",
            )
        )

    monkeypatch.setattr(Models, "tool_chat", tools)
    monkeypatch.setattr(Models, "chat", chat)
    s = mock_session(client, count=1)
    s = act(client, s, "generate")
    s = act(client, s, "start")
    row = dict(prompt=s["items"][0]["prompt"], answer="主答", replies={})
    s = act(client, s, "draft", items=[row])
    for n in range(1, 8):
        s = act(client, s, "follow", ai=True)
        turn = s["items"][0]["turns"][-1]
        row["replies"][turn["id"]] = f"补答{n}"
        s = act(client, s, "draft", items=[row])
    assert calls[-1]["recent"][-1]["answer"] == "补答6"
    assert calls[-1]["history_summary"][0]["answer"] == "补答1"
    url = "/api/sessions/" + s["id"]
    assert not client.get(url).json().get("context")
    history = client.get(url + "/messages").json()
    assert len(history) == 16 and history[-1]["body"] == "补答7"
    s = act(client, s, "report", items=[row], ai=True)
    assert client.get("/api/memories").json()[0]["quote"] == "补答7"
    trace = client.get(url + "/trace")
    assert any(e["parent_seq"] for e in trace.json() if e["name"] == "历史对话摘要")
    assert "补答7" not in trace.text
    client.app.dependency_overrides[current_user] = lambda: "other"
    assert client.get(url + "/messages").status_code == 404


def test_chroma_recall_and_forgetting(client, monkeypatch):
    from backend.app import recall

    monkeypatch.setattr(Models, "search_ready", property(lambda self: True))
    counts = []

    def embed(self, texts):
        counts.append(texts)
        return [[1.0, 0.2] for _ in texts]

    monkeypatch.setattr(Models, "embed", embed)
    monkeypatch.setattr(Models, "rerank", lambda self, q, docs: list(range(len(docs))))
    captured = []

    def tools(self, system, content, *args):
        captured.append(json.loads(content))
        raise ProviderError()

    monkeypatch.setattr(Models, "tool_chat", tools)
    path = "/api/memories"
    key = client.post(path, json=dict(kind="面试偏好", body="先聊压测")).json()["id"]
    assert client.post("/api/profiles/interviewer", json={"semantic": True}).is_success
    s = mock_session(client)
    s = act(client, s, "generate", ai=True)
    assert captured[-1]["memory"][0]["body"] == "先聊压测"
    trace = client.get("/api/sessions/" + s["id"] + "/trace")
    assert any(x["name"] == "向量召回与重排" and x["status"] == "成功" for x in trace.json()), (
        trace.text
    )
    assert counts[0] == ["先聊压测"]
    assert client.delete(path + "/" + key + "?revision=1").is_success
    s = act(client, s, "generate", ai=True)
    assert "memory" not in captured[-1]
    client.post(path, json=dict(kind="面试偏好", body="询问团队协作"))
    monkeypatch.setattr(recall, "collection", lambda cfg: (_ for _ in ()).throw(ValueError()))
    act(client, s, "generate", ai=True)
    assert captured[-1]["memory"][0]["body"] == "询问团队协作"


def test_evidence_bound_memory_and_corrections(client, monkeypatch):
    original = "我负责订单平台的缓存更新。我希望多练系统设计。"

    def chat(self, system, content):
        if "items" in json.loads(content):
            return json.dumps({"summary": "第 1 题表现好"})
        return json.dumps(
            dict(
                grade="表现好",
                quote="缓存更新",
                memory="理解缓存更新边界",
                project_fact="我负责订单平台的缓存更新",
                preference="我希望多练系统设计",
                finding="说明职责",
                suggestion="补证据",
                reference=SAMPLE_ANSWER,
                probe="如何验证",
            )
        )

    monkeypatch.setattr(Models, "chat", chat)
    s = create(client, text="问：项目？\n答：" + original)
    s = act(client, s, "report", items=s["items"], ai=True)
    path = "/api/memories"

    def rows():
        return {x["kind"]: x for x in client.get(path).json()}

    assert set(rows()) == {"面试偏好", "能力观察", "项目事实"}
    x = rows()["面试偏好"]
    patch = dict(id=x["id"], revision=1, kind="面试偏好", body="多问缓存", status="paused")
    assert client.post(path, json=patch).is_success
    s = act(client, s, "retry", ai=True)
    assert rows()["面试偏好"]["body"] == "多问缓存" and rows()["面试偏好"]["status"] == "paused"
    s = act(client, s, "retry", ai=True, items=[dict(prompt="项目？", answer="缓存更新")])
    assert set(rows()) == {"能力观察"}
    assert original not in client.get("/api/sessions/" + s["id"] + "/trace").text


def test_coach_context_budget_and_mcp_policy(client, monkeypatch):
    from backend.app import mcp

    seen = []

    def exchange(cfg, url, selected=None, query=""):
        if selected:
            seen.append(query)
            return "只读资料"
        return [dict(tool="guide", signature="v1", uses_query=True)]

    monkeypatch.setattr(mcp, "exchange", exchange)
    ext = client.post(
        "/api/capabilities",
        json=dict(
            kind="mcp",
            name="综合",
            tool="guide",
            signature="v1",
            stage="review",
            body="https://example.org/mcp",
        ),
    ).json()["id"]
    assert client.post(
        "/api/profiles/coach", json=dict(evidence=True, budget=3000, mcp=[ext + "@1"])
    ).is_success

    def tools(self, system, content, specs, invoke):
        assert set(x["function"]["name"] for x in specs) == {"read_evidence", "mcp_" + ext}
        assert len(json.loads(content)["answer"]) < 1000
        assert "对照" in invoke("read_evidence", {})
        assert invoke("mcp_" + ext, {}) == "只读资料"
        return json.dumps(
            dict(
                grade="可改进",
                quote="对照",
                finding="检查",
                suggestion="抽样",
                probe="如何做",
                reference=SAMPLE_ANSWER,
            )
        )

    monkeypatch.setattr(Models, "tool_chat", tools)
    s = create(client, text="问：验证？\n答：对照" + "原答" * 1900)
    s = act(client, s, "report", items=s["items"], ai=True)
    assert seen == ["面试 答题 评价 标准"]
    trace = client.get("/api/sessions/" + s["id"] + "/trace")
    assert "压缩输入材料" in trace.text and "只读资料" not in trace.text
