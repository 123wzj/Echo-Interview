"""Single-process session coordinator. Business checkpoints outlive sampled traces."""

import json
import re
from contextlib import contextmanager
from datetime import UTC, datetime
from hashlib import sha256
from threading import Lock
from time import perf_counter
from typing import Literal
from uuid import UUID, uuid4

from fastapi import Depends, HTTPException, UploadFile
from opentelemetry.trace import StatusCode, format_span_id, format_trace_id
from pydantic import BaseModel, ConfigDict, Field

from . import agent, bank, dialogue, management, materials, profiles, recall, runtime
from .db import connect
from .providers import ProviderError, usage


class Base(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class New(Base):
    request_id: UUID
    kind: Literal["review", "mock", "practice"]
    title: str = Field(min_length=1, max_length=80)
    company: str = Field(default="", max_length=60)
    role: str = Field(default="", max_length=60)
    round: str = Field(default="", max_length=35)
    jd: str = Field(default="", max_length=25000)
    resume: str = Field(default="", max_length=45000)
    text: str = Field(default="", max_length=80000)
    count: int = Field(default=10, ge=1, le=20)
    difficulty: str = Field(default="常规", max_length=20)
    focus: str = Field(default="综合技术面", max_length=20)
    ai: bool = False
    online: bool = False
    by_role: bool = False
    receipts: list[UUID] = Field(default_factory=list, max_length=20)


class Edit(Base):
    question_id: str = Field(default="", max_length=32)
    prompt: str = Field(min_length=1, max_length=5000)
    answer: str = Field(default="", max_length=20000)
    follow: str = Field(default="", max_length=15000)
    replies: dict[str, str] = Field(default_factory=dict, max_length=30)
    note: str = Field(default="", max_length=4000)
    source: str = Field(default="", max_length=80)
    reference: str = Field(default="", max_length=4000)
    probe: str = Field(default="", max_length=800)
    line: int = Field(default=0, ge=0)
    uncertain: bool = False
    skipped: bool = False
    seen: bool = False
    starred: bool = False
    weak: bool = False
    origin: str = Field(default="", max_length=110)


class Action(Base):
    revision: int
    op: Literal[
        "generate",
        "search",
        "correct",
        "draft",
        "reveal",
        "mark",
        "start",
        "report",
        "retry",
        "resume",
        "retry_failed",
        "follow",
        "extract",
        "reorder",
    ]
    items: list[Edit] = Field(default_factory=list, max_length=100)
    auto_memory: bool = True
    bank_ids: list[str] = Field(default_factory=list, max_length=8)
    memory_ids: list[str] = Field(default_factory=list, max_length=5)
    mcp_ids: list[str] = Field(default_factory=list, max_length=3)
    projects: list[str] = Field(default_factory=list, max_length=8)
    selected: list[int] = Field(default_factory=list, max_length=8)
    result: Literal["通过", "未通过", "待定", "未知"] = "未知"
    index: int = Field(default=0, ge=0, le=99)
    ai: bool = False
    flag: Literal["starred", "weak"] = "starred"


def require(ok: object, message="当前场次状态已变化，请刷新后重试。"):
    if not ok:
        raise HTTPException(409, message)


class Run:
    def __init__(self, cfg, models, stage, sid, state, owner):
        self.owner = owner
        self.reviewed = []
        self.observations = 0
        self.cfg = cfg
        self.models = models
        self.stage = stage
        self.sid = sid
        self.s = state
        self.id = uuid4().hex
        self.blocked = False
        self.parents = []
        self.policies = {}

    def policy(self, role):
        if role not in self.policies:
            self.policies[role] = profiles.get(self.cfg.sqlite_path, self.owner, role)
        return self.policies[role]

    @contextmanager
    def step(self, name: str, tool="本地", number=None):
        with self.stage("agent.step", attributes={"policy_version": "session-v4"}) as span:
            ctx = span.get_span_context()
            start = perf_counter()
            marker = usage.set(None)
            detail = {"policy": "session-v4"}
            receipt = profiles.meter.set(detail)
            with connect(self.cfg.sqlite_path) as db:
                seq = db.execute(
                    """INSERT INTO steps
                    (interview_id,run_id,trace_id,span_id,name,question_no,started,status,tool,summary)
                    VALUES(?,?,?,?,?,?,?,'运行中',?,'')""",
                    (
                        self.sid,
                        self.id,
                        format_trace_id(ctx.trace_id),
                        format_span_id(ctx.span_id),
                        name,
                        number,
                        datetime.now(UTC).isoformat(),
                        tool,
                    ),
                ).lastrowid
            parent = self.parents[-1] if self.parents else None
            self.parents.append(seq)
            event = {"status": "成功", "summary": ""}
            try:
                yield event
            except Exception:
                event.update(status="失败", summary="步骤未完成，已保留此前结果。")
                raise
            finally:
                self.parents.pop()
                profiles.meter.reset(receipt)
                used = usage.get()
                usage.reset(marker)
                if event["status"] in ("失败", "降级"):
                    span.set_status(StatusCode.ERROR)
                with connect(self.cfg.sqlite_path) as db:
                    db.execute(
                        "UPDATE steps SET duration_ms=?,status=?,summary=?,tokens=?,parent_seq=?,detail=?,tool=? WHERE seq=?",
                        (
                            round((perf_counter() - start) * 1000),
                            event["status"],
                            event["summary"],
                            used,
                            parent,
                            profiles.describe(detail),
                            detail.get("model", tool),
                            seq,
                        ),
                    )

    def search(self):
        s = self.s
        with self.step("公开面经检索", "Tavily") as e:
            try:
                s["sources"] = agent.search_web(self.models, s["query"])
                e["summary"] = f"去重后 {len(s['sources'])} 条公开结果，待确认适用性"
                if not s["sources"]:
                    e["status"] = "无结果"
                s["search_error"] = (
                    "" if s["sources"] else "未检索到合适来源，可以调整岗位或仅按已有材料组卷。"
                )
            except (ProviderError, ValueError, KeyError, TypeError):
                s["search_error"] = "搜索未完成，可重试或仅按 JD 和简历组卷。"
                e.update(status="失败", summary=s["search_error"])

    def extract(self, ai):
        s = self.s
        with self.step("文档问答归组", self.cfg.llm_model if ai else "本地解析") as e:
            rows = materials.parse(s["text"])
            if ai:
                try:
                    with runtime.bind(self, "extract", None):
                        parsed = agent.extract(self.models, s["text"])
                    if len(parsed) < len(rows):
                        raise ValueError
                    rows = parsed
                except (ProviderError, KeyError, ValueError, TypeError, IndexError):
                    e.update(status="降级", summary="模型不可用或引用不完整，已采用本地解析。")
            s["warning"] = e["summary"]
            if len(rows) > 100:
                s["warning"] += "超过 100 道题，当前只显示前 100 道。请拆分文档。"
            s["items"] = [
                {**q, "question_id": uuid4().hex, "source": "真实面试"} for q in rows[:100]
            ]
            e["summary"] += f"识别 {len(s['items'])} 道主问题"
        s["status"] = "待校对"

    def prepare(self):
        s = self.s
        with self.step("创建场次") as e:
            e["summary"] = "材料已存入本地工作区"
        if s["kind"] == "review":
            s["result"] = materials.result_from(s["text"])
            self.extract(s["ai"])
        elif s["kind"] == "mock":
            with self.step("岗位材料解析") as e:
                e["summary"] = f"岗位要求 {len(s['jd'])} 字"
            with self.step("简历项目提取") as e:
                s["projects"] = materials.projects(s["resume"])
                e["summary"] = f"提取 {len(s['projects'])} 个候选项目，允许手动调整"
            if s["online"]:
                self.search()
            else:
                with self.step("公开面经检索") as e:
                    e.update(status="跳过", summary="用户未启用联网")
            s["status"] = "待组卷"
        else:
            with self.step("题库组卷") as e:
                for q in s["items"]:
                    q["question_id"] = uuid4().hex
                e["summary"] = f"选取 {len(s['items'])} 题"
            s["status"] = "待练习"

    def generate(self, a):
        s = self.s
        require(s["kind"] == "mock" and s["status"] in ("待组卷", "待练习"))
        public = [x for x in s["sources"] if not x.get("id")]
        require(all(0 <= i < len(public) for i in a.selected))
        require(len(a.bank_ids) <= s["count"], "勾选的面经题超过本场题数，请减少选择。")
        saved = bank.selected(self.cfg.sqlite_path, self.owner, a.bank_ids)
        s.update(sources=public + saved, auto_memory=a.auto_memory)
        a.selected.extend(range(len(public), len(public) + len(saved)))
        require(
            all(0 < len(x.strip()) <= 120 for x in a.projects),
            "请检查项目名称，每项不超过 120 字。",
        )
        s.update(
            projects=list(dict.fromkeys(a.projects)),
            selected=list(dict.fromkeys(a.selected)),
            warning="",
            ai=a.ai,
        )
        with self.step("规划题型与来源") as e:
            rows = agent.plan(s)
            e["summary"] = (
                f"共 {len(rows)} 题，简历项目题 {sum(t['source'] == '简历深挖' for t in rows)} 道"
            )
        with self.step("批量出题与参考答案", self.cfg.llm_model if a.ai else "本地模板") as e:
            if a.ai:
                try:
                    with runtime.bind(self, "generate", a):
                        rows = agent.compose(self.models, s, rows)
                    count = sum(q["generator"] == "本地模板" for q in rows)
                    if count:
                        s["warning"] = f"{count} 道题未通过项目名或答案格式校验，已用本地模板补齐。"
                        e.update(status="降级", summary=s["warning"])
                except (ProviderError, KeyError, ValueError, TypeError, IndexError):
                    s["warning"] = "模型不可用或题单校验未通过。当前为本地模板，可重新组卷。"
                    e.update(status="降级", summary=s["warning"])
            e["summary"] += f"已生成 {len(rows)} 道题及作答要点"
        with self.step("题源与数量校验") as e:
            require(
                len(rows) == s["count"]
                and all(q.get("reference") and q.get("prompt") for q in rows),
                "题单校验失败，请调整项目再生成。",
            )
            for q in rows:
                q["question_id"] = uuid4().hex
                q.setdefault("generator", "本地模板")
            e["summary"] = f"{len(rows)} 个题源引用已绑定"
        for i, q in enumerate(rows, 1):
            with self.step("题目与答案确认", number=i) as event:
                event["summary"] = q["source"] + " · " + q["generator"] + " · 参考答案已生成"
                if a.ai and q["generator"] == "本地模板":
                    event["status"] = "降级"
        s.update(
            items=rows,
            status="待练习",
            generation=rows[0]["generator"]
            if len({q["generator"] for q in rows}) == 1
            else "AI 生成与本地补题",
        )

    def report(self, ai, index=None, failed_only=False):
        s = self.s
        s["warning"] = ""
        s["ai"] = ai
        s.pop("summary", None)
        for i, q in enumerate(s["items"]):
            if (index is not None and index != i) or (failed_only and q.get("grade") != "分析失败"):
                continue
            use = ai and q.get("answer") and not q.get("uncertain")
            with self.step("逐题复盘", self.cfg.llm_model if use else "本地规则", i + 1) as e:
                try:
                    if use and self.blocked:
                        raise ProviderError()
                    with runtime.bind(self, "review", None, i + 1):
                        evaluation = agent.feedback(self.models, q, ai)
                    q.update(evaluation)
                    q["method"] = "AI 复盘" if use else "本地检查"
                    e["summary"] = q["grade"]
                except (ProviderError, ValueError, KeyError, TypeError, IndexError) as exc:
                    skipped = self.blocked
                    if isinstance(exc, ProviderError):
                        self.blocked = True
                    if s["kind"] == "review":
                        for key in ("quote", "reference", "probe"):
                            q.pop(key, None)
                    q.update(agent.feedback(self.models, q, False))
                    q.update(method="本地检查", grade="分析失败")
                    e.update(
                        status="跳过" if skipped else "失败",
                        summary="上游不可用，暂停后续调用"
                        if skipped
                        else (
                            "模型服务不可用，可重试"
                            if isinstance(exc, ProviderError)
                            else "输出格式或原文引用校验失败，可重试"
                        ),
                    )
                    s["warning"] = "部分模型分析未完成，已保留本地检查线索。可只重试失败题。"
            if ai:
                # Commit individual results so an interrupted report can resume without rebilling completed questions.
                s["status"] = "部分失败"
                with (
                    self.step("证据校验与记忆写入", number=i + 1) as entry,
                    connect(self.cfg.sqlite_path) as db,
                ):
                    saved = management.observe(db, self.owner, self.sid, [(i + 1, q)])
                    entry["summary"] = f"保存 {saved} 条记忆" if saved else "无可提取证据或已排除"
                    self.observations += saved
                    for key in ("memory", "project_fact", "preference"):
                        q.pop(key, None)
                    db.execute(
                        "UPDATE sessions SET state=? WHERE interview_id=?",
                        (json.dumps(s, ensure_ascii=False), self.sid),
                    )

            else:
                self.reviewed.append((i + 1, q))
        summarize_ai = (
            ai
            and not self.blocked
            and any(q.get("grade") in ("表现好", "可改进", "明显错误") for q in s["items"])
        )
        with self.step("整场汇总", self.cfg.llm_model if summarize_ai else "本地") as e:
            try:
                with runtime.bind(self, "summary", None):
                    s["summary"] = agent.summarize(self.models, s["items"], ai and not self.blocked)
            except (ProviderError, KeyError, TypeError, ValueError):
                s["summary"] = agent.summarize(self.models, s["items"], False)
                s["warning"] = "模型汇总暂不可用，已保留逐题反馈。"
                e.update(status="降级", summary=s["warning"])
            if not e["summary"]:
                e["summary"] = f"汇总 {len(s['items'])} 题"
        s["status"] = (
            "部分失败" if any(q.get("grade") == "分析失败" for q in s["items"]) else "已完成"
        )
        if s["status"] == "部分失败":
            s["warning"] = "部分模型分析未完成，已保留本地检查线索。可只重试失败题。"
        s["report_version"] = s.get("report_version", 0) + 1

    def act(self, a):
        s = self.s
        op = a.op
        rows = s["items"]
        idx = a.index
        review = s["kind"] == "review"
        done = s["status"] in ("已完成", "部分失败")
        if op in ("mark", "reveal", "follow", "retry"):
            require(idx < len(rows))
        if op == "resume":
            require(s["status"] == "准备中")
            self.prepare()
        elif op == "retry_failed":
            require(s["status"] == "部分失败")
            self.report(a.ai, failed_only=True)
        elif op == "extract":
            require(review and not done)
            self.extract(a.ai)
        elif op == "search":
            require(s["status"] == "待组卷")
            s["selected"] = []
            self.search()
        elif op == "generate":
            self.generate(a)
        elif op == "start":
            require(s["status"] == "待练习" and rows)
            with self.step("开始整场模拟"):
                s["status"] = "作答中"
        elif op == "reorder":
            require(s["status"] == "待练习" and a.items)
            lookup = {q["question_id"]: q for q in rows}
            require(
                len({x.question_id for x in a.items}) == len(a.items)
                and all(x.question_id in lookup for x in a.items)
            )
            with self.step("调整题单"):
                s["items"] = [lookup[x.question_id] for x in a.items]
        elif op in ("reveal", "mark"):
            with self.step("查看参考答案" if op == "reveal" else "调整题库标签", number=idx + 1):
                if op == "reveal" and not review and not done:
                    rows[idx]["seen"] = True
                if op == "mark":
                    rows[idx][a.flag] = not rows[idx].get(a.flag)
        elif op == "follow":
            require(s["status"] == "作答中")
            q = rows[idx]
            require(q["answer"], "请先填写回答。")
            require(len(q.get("turns", [])) < 25, "本题已有 25 次追问，请继续下一题。")
            a.memory_ids = []
            a.auto_memory = s.get("auto_memory", False)
            with (
                self.step("动态追问", self.cfg.llm_model if a.ai else "本地规则", idx + 1) as e,
                runtime.bind(self, "follow", a, idx + 1),
            ):
                probe = q.get("probe") or "请举一个你亲自处理过的具体例子。"
                if a.ai:
                    try:
                        probe = agent.field(
                            agent.ask(
                                self.models,
                                "根据当前项目题和用户实际回答追问一处细节，只输出 {probe:追问}。",
                                dialogue.history(self, idx),
                            ),
                            "probe",
                            500,
                        )
                    except (ValueError, TypeError, KeyError, ProviderError):
                        e.update(status="降级", summary="使用题单追问")
                elif re.search(r"\d+%", q["answer"]):
                    probe = "这个比例以什么为基线？如何排除样本偏差？"
                if probe in q.get("follow", ""):
                    probe = [
                        "哪些数据能验证这一点？",
                        "如果关键依赖失败，你会怎样降级？",
                        "还有什么替代方案？为什么放弃它？",
                        "这部分具体由你完成了哪些工作？",
                    ][len(q.get("turns", [])) % 4]
                dialogue.append_probe(q, probe)
        elif op == "retry":
            require(done)
            if a.items:
                edit = a.items[0]
                require(review)
                with self.step("修订原答", number=idx + 1):
                    q = rows[idx]
                    for key in ("prompt", "answer", "follow", "uncertain", "note"):
                        q[key] = getattr(edit, key)
                    for key in ("quote", "reference", "probe"):
                        q.pop(key, None)
            self.report(a.ai, idx)
        else:
            require(a.items and not done)
            if review:
                require(op in ("correct", "report") and s["status"] == "待校对")
                with self.step("校对整场问答") as e:
                    s["items"] = [
                        {
                            **r.model_dump(),
                            "question_id": r.question_id
                            if r.question_id in {q.get("question_id") for q in rows}
                            else uuid4().hex,
                            "source": "真实面试",
                        }
                        for r in a.items
                    ]
                    require(
                        len({q["question_id"] for q in s["items"]}) == len(s["items"]),
                        "重复的题目标识，请重新校对。",
                    )
                    s["result"] = a.result
                    e["summary"] = f"确认 {len(a.items)} 题"
            else:
                require(
                    op in ("draft", "report")
                    and s["status"] == "作答中"
                    and len(a.items) == len(rows)
                )
                with self.step("保存作答") as e:
                    for q, v in zip(rows, a.items, strict=True):
                        require(q["prompt"] == v.prompt)
                        require(
                            all(len(x) <= 4000 for x in v.replies.values()),
                            "单条补答最多 4000 字。",
                        )
                        if q.get("answer") != v.answer or any(
                            t["id"] in v.replies and t["answer"] != v.replies[t["id"]]
                            for t in q.get("turns", [])
                        ):
                            s.pop("context", None)
                        dialogue.update_turns(q, v.replies)
                        q.update(
                            seen=bool(q.get("seen") or v.seen),
                            answer=v.answer,
                            skipped=not v.answer and (v.skipped or op == "report"),
                        )
                    e["summary"] = f"已答 {sum(bool(q['answer']) for q in rows)} / {len(rows)}"
            if op == "report":
                with self.step("确认复盘" if review else "提交整卷"):
                    pass
                for q in s["items"]:
                    q.update(
                        grade="分析失败",
                        method="待分析",
                        finding="未完成分析",
                        suggestion="请重试未完成的题目。",
                    )
                self.report(a.ai)


class Start(New):
    items: list[Edit] = Field(default_factory=list, max_length=100)


def install(app, cfg, models, stage, identity):
    # One writer per session. Generation and analysis are bounded by a single execution slot.
    locks = [Lock() for _ in range(47)]
    heavy = Lock()
    path = cfg.sqlite_path
    receipts = {}
    receipt_lock = Lock()

    def load(owner, sid):
        with connect(path) as db:
            row = db.execute(
                """SELECT i.id,i.created_at,s.revision,s.state FROM sessions s JOIN interviews i
             ON s.interview_id=i.id WHERE i.owner_id=? AND i.id=?""",
                (owner, sid),
            ).fetchone()
        if not row:
            raise HTTPException(404, "该场次不存在。")
        return {
            **json.loads(row["state"]),
            "id": sid,
            "created_at": row["created_at"],
            "revision": row["revision"],
        }

    def commit(run, user):
        s = run.s
        with run.step("保存会话检查点") as e, connect(path) as db:
            db.execute(
                "UPDATE sessions SET state=?,revision=revision+1,updated=CURRENT_TIMESTAMP WHERE interview_id=?",
                (json.dumps(s, ensure_ascii=False), run.sid),
            )
            dialogue.save(db, run)
            e["summary"] = s["status"]
            if run.reviewed or run.observations:
                count = run.observations + management.observe(db, user, run.sid, run.reviewed)
                e["summary"] += f" · 自动保存记忆 {count} 条"
            if s.get("report_version"):
                snapshot = {
                    k: s.get(k) for k in ("report_version", "result", "summary", "items", "status")
                }
                db.execute(
                    "INSERT OR IGNORE INTO session_reports(interview_id,version,report) VALUES(?,?,?)",
                    (run.sid, s["report_version"], json.dumps(snapshot, ensure_ascii=False)),
                )
        if run.reviewed or run.observations:
            recall.cleanup(cfg, user)
        return load(user, run.sid)

    @app.post("/api/documents")
    def document(file: UploadFile, user: str = Depends(identity)):
        start = perf_counter()
        time = datetime.now(UTC).isoformat()
        with stage("document.read") as span:
            ctx = span.get_span_context()
            text = materials.read_document(file)
            receipt = uuid4()
            with receipt_lock:
                if len(receipts) >= 128:
                    receipts.pop(next(iter(receipts)))
                receipts[receipt] = (
                    user,
                    format_trace_id(ctx.trace_id),
                    format_span_id(ctx.span_id),
                    time,
                    round((perf_counter() - start) * 1000),
                    len(text),
                )
            return {"text": text, "receipt": str(receipt)}

    @app.get("/api/sessions")
    def sessions(user: str = Depends(identity)):
        with connect(path) as db:
            rows = db.execute(
                """SELECT i.id,i.created_at,s.revision,s.state,
                (SELECT GROUP_CONCAT(DISTINCT trace_id) FROM steps WHERE interview_id=i.id) AS trace_ids,
                (SELECT SUM(duration_ms) FROM steps WHERE interview_id=i.id AND parent_seq IS NULL) AS duration,
                (SELECT COUNT(*) FROM steps WHERE interview_id=i.id AND status IN ('失败','降级','无结果')) AS errors
                FROM sessions s JOIN interviews i
              ON i.id=s.interview_id WHERE i.owner_id=? ORDER BY s.updated DESC,i.rowid DESC""",
                (user,),
            ).fetchall()
        result = []
        for row in rows:
            s = json.loads(row["state"])
            public = {
                k: s[k] for k in ("title", "kind", "company", "role", "round", "status", "result")
            }
            public["items"] = [
                {
                    k: q[k]
                    for k in ("prompt", "source", "grade", "weak", "starred", "seen", "origin")
                    if k in q
                }
                | {"answered": bool(q.get("answer"))}
                for q in s["items"]
            ]
            result.append(
                {
                    **public,
                    "trace_ids": (row["trace_ids"] or "").split(","),
                    "duration": row["duration"],
                    "errors": row["errors"],
                    "follow_count": sum(len(q.get("follow", "").splitlines()) for q in s["items"]),
                    "id": row["id"],
                    "created_at": row["created_at"],
                    "revision": row["revision"],
                }
            )
        return result

    @app.post("/api/sessions")
    def create(payload: Start, user: str = Depends(identity)):
        sid = str(payload.request_id)
        digest = sha256(payload.model_dump_json().encode()).hexdigest()
        with locks[hash(sid) % len(locks)]:
            with connect(path) as db:
                if db.execute("SELECT id FROM interviews WHERE id=?", (sid,)).fetchone():
                    previous = load(user, sid)
                    require(previous.get("request_digest") == digest, "请求编号已被其他内容使用。")
                    return previous
                if payload.kind == "review":
                    require(payload.text, "请先导入本场材料。")
                if payload.kind == "mock":
                    require(
                        payload.jd and payload.role and payload.resume,
                        "岗位、JD 和简历都需要填写。",
                    )
                if payload.kind == "practice":
                    require(payload.items, "请至少选择一道题。")
                s = payload.model_dump(exclude={"request_id", "receipts"})
                s["request_digest"] = digest
                s.update(
                    items=s["items"] if payload.kind == "practice" else [],
                    result="未知",
                    projects=[],
                    sources=[],
                    selected=[],
                    warning="",
                    status="准备中",
                    query=" ".join(
                        filter(
                            None,
                            [
                                "" if payload.by_role else payload.company,
                                payload.role,
                                payload.round,
                                "面试 面经 项目 追问",
                            ],
                        )
                    ),
                )
                db.execute("INSERT OR IGNORE INTO users(id) VALUES(?)", (user,))
                db.execute(
                    "INSERT INTO interviews(id,owner_id,kind,title,request_id) VALUES(?,?,?,?,?)",
                    (
                        sid,
                        user,
                        "review" if payload.kind == "review" else "practice",
                        payload.title,
                        sid,
                    ),
                )
                db.execute(
                    "INSERT INTO sessions(interview_id,state) VALUES(?,?)",
                    (sid, json.dumps(s, ensure_ascii=False)),
                )
                with receipt_lock:
                    for key in dict.fromkeys(payload.receipts):
                        info = receipts.get(key)
                        if info and info[0] == user:
                            _, tid, span_id, started, elapsed, length = info
                            db.execute(
                                """INSERT INTO steps(interview_id,run_id,trace_id,span_id,name,started,duration_ms,status,tool,summary)
                            VALUES(?,?,?,?,'文档接收与文本抽取',?,?,'成功','本地解析',?)""",
                                (sid, key.hex, tid, span_id, started, elapsed, f"提取 {length} 字"),
                            )
            run = Run(cfg, models, stage, sid, s, user)
            with heavy:
                run.prepare()
            return commit(run, user)

    @app.get("/api/sessions/{sid}")
    def detail(sid: str, user: str = Depends(identity)):
        return load(user, sid)

    @app.post("/api/sessions/{sid}/actions")
    def change(sid: str, payload: Action, user: str = Depends(identity)):
        with locks[hash(sid) % len(locks)]:
            s = load(user, sid)
            require(payload.revision == s["revision"])
            run = Run(cfg, models, stage, sid, s, user)
            if payload.op in (
                "report",
                "retry",
                "retry_failed",
                "resume",
                "generate",
                "search",
                "extract",
                "follow",
            ):
                with heavy:
                    run.act(payload)
            else:
                run.act(payload)
            return commit(run, user)

    @app.get("/api/sessions/{sid}/reports/{version}")
    def historical(sid: str, version: int, user: str = Depends(identity)):
        load(user, sid)
        with connect(path) as db:
            row = db.execute(
                "SELECT report FROM session_reports WHERE interview_id=? AND version=?",
                (sid, version),
            ).fetchone()
        if not row:
            raise HTTPException(404, "未找到该版报告。")
        return json.loads(row["report"])

    @app.get("/api/sessions/{sid}/messages")
    def messages(sid: str, user: str = Depends(identity)):
        load(user, sid)
        with connect(path) as db:
            return [
                dict(r)
                for r in db.execute("SELECT * FROM messages WHERE session=? ORDER BY seq", (sid,))
            ]

    @app.get("/api/sessions/{sid}/trace")
    def trace(sid: str, user: str = Depends(identity)):
        load(user, sid)
        with connect(path) as db:
            return [
                {**dict(row), "detail": json.loads(row["detail"])}
                for row in db.execute(
                    "SELECT * FROM steps WHERE interview_id=? ORDER BY seq", (sid,)
                )
            ]

    @app.delete("/api/sessions/{sid}")
    def delete(sid: str, user: str = Depends(identity)):
        with locks[hash(sid) % len(locks)], connect(path) as db:
            load(user, sid)
            db.execute("DELETE FROM interviews WHERE id=? AND owner_id=?", (sid, user))
            recall.cleanup(cfg, user)
        return {"deleted": True}
