"""Role-specific prompt, model, permissions and accounting policies."""

import json
import math
from contextvars import ContextVar
from typing import Literal

from fastapi import Depends
from pydantic import Field

from .db import connect
from .management import Input, check, ensure

Role = Literal["interviewer", "coach"]
meter: ContextVar = ContextVar("model_meter", default=None)
model_name: ContextVar = ContextVar("model_name", default=None)


class Profile(Input):
    revision: int = Field(default=0, ge=0)
    model: str = Field(default="", max_length=100, pattern=r"^[a-zA-Z0-9._:/-]*$")
    prompt: str = Field(default="", max_length=2500)
    budget: int = Field(default=16000, ge=3000, le=64000)
    input_rate: float | None = Field(default=None, ge=0, le=1000000, allow_inf_nan=False)
    output_rate: float | None = Field(default=None, ge=0, le=1000000, allow_inf_nan=False)
    disabled: list[str] = Field(default_factory=list, max_length=200)
    mcp: list[str] = Field(default_factory=list, max_length=50)
    evidence: bool = False
    auto_memory: bool = True
    semantic: bool = False


def get(path, user, role):
    with connect(path) as db:
        row = db.execute(
            "SELECT config FROM profiles WHERE owner=? AND role=?", (user, role)
        ).fetchone()
        return Profile.model_validate_json(row[0]) if row else Profile()


def install(app, cfg, identity):
    @app.get("/api/profiles")
    def profiles(user: str = Depends(identity)):
        return {
            **{k: get(cfg.sqlite_path, user, k) for k in ("interviewer", "coach")},
            "default_model": cfg.llm_model,
        }

    @app.post("/api/profiles/{role}")
    def save(role: Role, profile: Profile, user: str = Depends(identity)):
        with connect(cfg.sqlite_path) as db:
            ensure(db, user)
            old = db.execute(
                "SELECT revision FROM profiles WHERE owner=? AND role=?", (user, role)
            ).fetchone()
            check(profile.revision == (old[0] if old else 0))
            profile.revision += 1
            db.execute(
                """INSERT INTO profiles(owner,role,revision,config) VALUES(?,?,?,?)
            ON CONFLICT(owner,role) DO UPDATE SET revision=excluded.revision,config=excluded.config,updated=CURRENT_TIMESTAMP""",
                (user, role, profile.revision, profile.model_dump_json()),
            )
        return profile


def estimate(s):
    # Conservative input estimate for mixed Chinese and ASCII.
    return math.ceil(sum(1.4 if ord(c) > 127 else 0.4 for c in s))


def record(payload, response):
    current = meter.get()
    if current is None or not payload.get("model"):
        return
    stats = response.get("usage") or {}
    if not isinstance(stats, dict):
        stats = {}

    def value(key):
        n = stats.get(key)
        return n if type(n) is int and n >= 0 else None

    pin, pout = value("prompt_tokens"), value("completion_tokens")
    total = value("total_tokens")
    if total is None and pin is not None and pout is not None:
        total = pin + pout
    cost = None
    if "messages" in payload:
        rates = current.get("rates")
        if rates and None not in (*rates, pin, pout):
            cost = (rates[0] * pin + rates[1] * pout) / 1000000
    current.setdefault("calls", []).append(
        dict(
            model=payload["model"],
            input=pin,
            output=pout,
            total=total,
            cost=cost,
            estimated_input=estimate(json.dumps(payload, ensure_ascii=False)),
        )
    )


def describe(meta):
    return json.dumps(meta, ensure_ascii=False)
