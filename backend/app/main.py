from contextlib import asynccontextmanager, contextmanager
from typing import Literal
from uuid import UUID, uuid4

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from opentelemetry.trace import StatusCode, format_trace_id
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .coach import OfflineCoach
from .config import Settings
from .db import connect, migrate
from .telemetry import provider


class Entry(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    request_id: UUID
    kind: Literal["review", "practice"] = "review"
    title: str = Field(min_length=1, max_length=80)
    prompt: str = Field(min_length=1, max_length=500)
    answer: str = Field(min_length=1, max_length=5000)


def current_user() -> str:
    # Local single-user prototype. Never accept an owner ID supplied by clients.
    return "local-demo"


SELECT = """
SELECT i.id,i.kind,i.title,i.created_at,q.prompt,q.answer,
       o.finding,o.suggestion,o.evidence,o.policy_version,o.trace_id
FROM interviews i JOIN questions q ON q.interview_id=i.id AND q.position=1
JOIN observations o ON o.question_id=q.id AND q.revision=o.revision
WHERE i.owner_id=?
"""


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or Settings()
    coach = OfflineCoach()

    @asynccontextmanager
    async def lifespan(app):
        migrate(cfg.sqlite_path)
        app.state.sdk = provider(cfg)
        try:
            yield
        finally:
            app.state.sdk.shutdown()

    app = FastAPI(title="回声 · 本地复盘 API", lifespan=lifespan)
    app.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
    )

    @contextmanager
    def stage(name, **kwargs):
        tracer = app.state.sdk.get_tracer("interview")
        with tracer.start_as_current_span(
            name, record_exception=False, set_status_on_exception=False, **kwargs
        ) as span:
            try:
                yield span
            except Exception as exc:
                span.set_status(StatusCode.ERROR)
                span.set_attribute("error_type", type(exc).__name__)
                raise

    @app.middleware("http")
    async def observe(request: Request, call_next):
        ctx = TraceContextTextMapPropagator().extract(request.headers)
        with stage("http.request", context=ctx) as span:
            tid = format_trace_id(span.get_span_context().trace_id)
            try:
                response = await call_next(request)
            except Exception as exc:
                span.set_attribute("error_type", type(exc).__name__)
                response = JSONResponse({"detail": "服务暂时不可用，请稍后重试。"}, status_code=500)
            span.set_attribute("route", getattr(request.scope.get("route"), "path", "unmatched"))
            span.set_attribute("http.status_code", response.status_code)
            if response.status_code >= 400:
                span.set_status(StatusCode.ERROR)
            response.headers["X-Trace-Id"] = tid
            response.headers["Cache-Control"] = "no-store"
            return response

    @app.exception_handler(RequestValidationError)
    async def invalid(request, exc):
        return JSONResponse({"detail": "请检查字段长度和格式。"}, status_code=422)

    @app.get("/api/health")
    def health():
        with connect(cfg.sqlite_path) as db:
            version = db.execute("PRAGMA user_version").fetchone()[0]
        return {"status": "ok", "mode": "offline", "schema": version}

    @app.get("/api/reviews")
    def list_reviews(user: str = Depends(current_user)):
        with stage("sqlite.list"), connect(cfg.sqlite_path) as db:
            return [
                dict(row)
                for row in db.execute(SELECT + " ORDER BY i.created_at DESC,i.rowid DESC", (user,))
            ]

    @app.post("/api/reviews")
    def review(item: Entry, user: str = Depends(current_user)):
        key = str(item.request_id)
        with stage("coach.evaluate", attributes={"policy_version": coach.version}):
            feedback = coach.evaluate(item.answer)
        with stage("sqlite.save") as span, connect(cfg.sqlite_path) as db:
            db.execute("BEGIN IMMEDIATE")
            old = db.execute(SELECT + " AND i.request_id=?", (user, key)).fetchone()
            if old:
                if any(old[f] != getattr(item, f) for f in ("kind", "title", "prompt", "answer")):
                    raise HTTPException(409, "请求编号已被其他内容使用。")
                return dict(old)
            iid, qid = uuid4().hex, uuid4().hex
            db.execute("INSERT OR IGNORE INTO users(id) VALUES(?)", (user,))
            db.execute(
                "INSERT INTO interviews(id,owner_id,kind,title,request_id) VALUES(?,?,?,?,?)",
                (iid, user, item.kind, item.title, key),
            )
            db.execute(
                "INSERT INTO questions(id,interview_id,position,prompt,answer) VALUES(?,?,1,?,?)",
                (qid, iid, item.prompt, item.answer),
            )
            db.execute(
                """INSERT INTO observations
                (id,question_id,revision,policy_version,finding,suggestion,evidence,trace_id)
                VALUES (?,?,1,?,?,?,?,?)""",
                (
                    uuid4().hex,
                    qid,
                    coach.version,
                    feedback.finding,
                    feedback.suggestion,
                    feedback.evidence,
                    format_trace_id(span.get_span_context().trace_id),
                ),
            )
            return dict(db.execute(SELECT + " AND i.id=?", (user, iid)).fetchone())

    @app.delete("/api/reviews/{record_id}", status_code=204)
    def remove(record_id: str, user: str = Depends(current_user)):
        with stage("sqlite.delete"), connect(cfg.sqlite_path) as db:
            deleted = db.execute(
                "DELETE FROM interviews WHERE owner_id=? AND id=?", (user, record_id)
            )
            if not deleted.rowcount:
                raise HTTPException(404, "没有找到这条记录。")
        return Response(status_code=204)

    return app
