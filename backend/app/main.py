from contextlib import asynccontextmanager, contextmanager
from threading import Lock
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from opentelemetry.trace import StatusCode, format_trace_id
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import bank, harness, management, profiles
from .coach import OfflineCoach
from .config import Settings
from .db import connect, migrate
from .providers import Models, ProviderError
from .telemetry import provider


class Entry(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    request_id: UUID
    kind: Literal["review", "practice"] = "review"
    title: str = Field(min_length=1, max_length=80)
    prompt: str = Field(min_length=1, max_length=500)
    answer: str = Field(min_length=1, max_length=5000)
    use_ai: bool = False


class Search(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    query: str = Field(min_length=1, max_length=150)
    documents: list[Annotated[str, Field(min_length=1, max_length=300)]] = Field(
        min_length=1, max_length=12
    )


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
    models = Models(cfg)
    review_lock = Lock()
    search_lock = Lock()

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

    @app.exception_handler(ProviderError)
    async def unavailable(request, exc):
        return JSONResponse(
            {"detail": "模型暂不可用，请检查配置或切换到离线模式。"}, status_code=502
        )

    @app.get("/api/health")
    def health():
        with connect(cfg.sqlite_path) as db:
            version = db.execute("PRAGMA user_version").fetchone()[0]
        return {
            "status": "ok",
            "mode": "opt-in" if models.chat_ready else "offline",
            "schema": version,
            "chat_configured": models.chat_ready,
            "search_configured": models.search_ready,
            "tavily_configured": cfg.search_provider == "tavily"
            and bool(cfg.search_api_key.get_secret_value()),
        }

    @app.post("/api/topics/search")
    def search(item: Search):
        with search_lock, stage("topics.search"):
            return models.search(item.query, item.documents)

    @app.get("/api/reviews")
    def list_reviews(user: str = Depends(current_user)):
        with stage("sqlite.list"), connect(cfg.sqlite_path) as db:
            return [
                dict(row)
                for row in db.execute(SELECT + " ORDER BY i.created_at DESC,i.rowid DESC", (user,))
            ]

    @app.post("/api/reviews")
    def review(item: Entry, user: str = Depends(current_user)):
        # One local process. Serialize retries without holding a SQL transaction over HTTP.
        with review_lock:
            return save(item, user)

    def save(item: Entry, user: str):
        key = str(item.request_id)
        version = "ai-review-v1" if item.use_ai else coach.version
        with connect(cfg.sqlite_path) as db:
            old = db.execute(SELECT + " AND i.request_id=?", (user, key)).fetchone()
            if old:
                if old["policy_version"] != version or any(
                    old[f] != getattr(item, f) for f in ("kind", "title", "prompt", "answer")
                ):
                    raise HTTPException(409, "请求编号已被其他内容使用。")
                return dict(old)
        with stage("coach.evaluate", attributes={"policy_version": version}):
            feedback = (
                models.evaluate(item.prompt, item.answer)
                if item.use_ai
                else coach.evaluate(item.answer)
            )
        with stage("sqlite.save") as span, connect(cfg.sqlite_path) as db:
            db.execute("BEGIN IMMEDIATE")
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
                    version,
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

    profiles.install(app, cfg, current_user)
    bank.install(app, cfg, current_user)
    management.install(app, cfg, current_user)
    harness.install(app, cfg, models, stage, current_user)
    return app
