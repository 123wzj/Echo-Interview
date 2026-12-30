"""Private workspace records. Owner is always supplied by the application."""

import sqlite3
from hashlib import sha256
from typing import Literal
from uuid import uuid4

from fastapi import Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from . import dialogue, materials, mcp, recall
from .db import connect

BUILTINS = {
    "read_job": "读取本场目标岗位、轮次及 JD，补全题目约束。",
    "read_projects": "读取本场确认的项目段落，核对本人职责与技术细节。",
    "read_sources": "查阅本场勾选的面经片段，不发起网络请求。",
    "read_memory": "读取本场召回的有效记忆，追问排除历史能力观察。",
    "read_evidence": "复盘时核对本题候选人原答及历次补答，不读取其他会话。",
}


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Resume(Input):
    title: str = Field(min_length=1, max_length=80)
    role: str = Field(default="", max_length=60)
    body: str = Field(min_length=1, max_length=45000)
    id: str = ""
    version: int = 0


class Memory(Input):
    kind: Literal["项目事实", "面试偏好", "能力观察"]
    body: str = Field(min_length=1, max_length=1000)
    status: Literal["active", "paused"] = "active"
    id: str = ""
    revision: int = 0


class Extension(Input):
    kind: Literal["skill", "mcp"]
    name: str = Field(min_length=1, max_length=60)
    body: str = Field(min_length=1, max_length=4000)
    stage: Literal["generate", "follow", "review"]
    tool: str = Field(default="", max_length=80)
    signature: str = Field(default="", max_length=64)
    enabled: bool = True
    id: str = ""
    revision: int = 0


class Endpoint(Input):
    url: str = Field(min_length=1, max_length=500)


class Toggle(Input):
    enabled: bool


def check(value):
    if not value:
        raise HTTPException(409, "记录已更新或不存在，请刷新后重试。")


def ensure(db, user):
    db.execute("INSERT OR IGNORE INTO users(id) VALUES(?)", (user,))


def capabilities(path, user):
    with connect(path) as db:
        disabled = {
            x[0] for x in db.execute("SELECT name FROM disabled_tools WHERE owner=?", (user,))
        }
        extensions = [
            dict(x)
            for x in db.execute(
                "SELECT * FROM extensions WHERE owner=? ORDER BY rowid DESC", (user,)
            )
        ]
    return {
        "builtins": [
            {"name": k, "body": v, "enabled": k not in disabled} for k, v in BUILTINS.items()
        ],
        "extensions": extensions,
    }


def observe(db, user, sid, reviewed):
    count = 0
    for number, q in reviewed:
        key = q.get("question_id")
        if not key:
            continue
        answers = dialogue.replies(q)
        digest = sha256("\n".join(answers).encode()).hexdigest()
        eligible = q.get("method") == "AI 复盘" and not q.get("seen") and not q.get("uncertain")
        for kind, suffix, field in [
            ("能力观察", "", "quote"),
            ("项目事实", ":fact", "project_fact"),
            ("面试偏好", ":preference", "preference"),
        ]:
            ident = key + suffix
            quote = q.get(field, "")
            supported = eligible and quote and any(quote in part for part in answers)
            if not suffix:
                supported = supported and q.get("grade") in ("明显错误", "可改进", "表现好")
            if not supported:
                # A temporary provider failure must not erase a user's correction.
                db.execute(
                    "DELETE FROM memories WHERE owner=? AND source=? AND question=? AND status!='forgotten' AND NOT (edited=1 AND evidence=?)",
                    (user, sid, ident, digest),
                )
                continue
            body = quote if suffix else q.get("memory") or q["finding"]
            count += db.execute(
                """INSERT INTO memories(id,owner,kind,body,status,source,question,number,quote,created,evidence)
            VALUES(?,?,?,?,'active',?,?,?,?,CURRENT_TIMESTAMP,?)
            ON CONFLICT(owner,source,question) DO UPDATE SET
            body=CASE WHEN memories.edited=1 AND memories.evidence=excluded.evidence THEN memories.body ELSE excluded.body END,
            edited=CASE WHEN memories.evidence=excluded.evidence THEN memories.edited ELSE 0 END,
            number=excluded.number,quote=excluded.quote,evidence=excluded.evidence,
            revision=revision+1,updated=CURRENT_TIMESTAMP WHERE memories.status!='forgotten'""",
                (
                    uuid4().hex,
                    user,
                    kind,
                    materials.redact(body)[:1000],
                    sid,
                    ident,
                    number,
                    quote[:240],
                    digest,
                ),
            ).rowcount

    return count


def selected_memories(path, user, ids):
    with connect(path) as db:
        found = []
        for token in dict.fromkeys(ids):
            key, _, revision = token.partition("@")
            row = db.execute(
                "SELECT kind,body FROM memories WHERE owner=? AND id=? AND status='active' AND revision=?",
                (user, key, revision),
            ).fetchone()
            if row:
                found.append(dict(row))
        return found


def discover(cfg, url):
    try:
        result = mcp.exchange(cfg, url)
        if not isinstance(result, list):
            raise ValueError
        return result
    except Exception:
        raise HTTPException(422, "无法发现工具，请检查公开 HTTPS 地址及服务的 MCP 协议。") from None


def install(app, cfg, identity):
    path = cfg.sqlite_path

    @app.get("/api/resumes")
    def resumes(user: str = Depends(identity)):
        with connect(path) as db:
            return [
                dict(x)
                for x in db.execute(
                    "SELECT id,version,title,role,updated,length(body) AS size FROM resumes WHERE owner=? ORDER BY rowid DESC",
                    (user,),
                )
            ]

    @app.get("/api/resumes/{rid}/{version}")
    def resume(rid: str, version: int, user: str = Depends(identity)):
        with connect(path) as db:
            row = db.execute(
                "SELECT id,version,title,role,body,updated FROM resumes WHERE owner=? AND id=? AND version=?",
                (user, rid, version),
            ).fetchone()
        if not row:
            raise HTTPException(404, "简历版本不存在。")
        return {**dict(row), "projects": materials.projects(row["body"])}

    @app.post("/api/resumes")
    def save_resume(item: Resume, user: str = Depends(identity)):
        with connect(path) as db:
            ensure(db, user)
            rid = item.id or uuid4().hex
            latest = db.execute(
                "SELECT MAX(version) FROM resumes WHERE owner=? AND id=?", (user, rid)
            ).fetchone()[0]
            check((not item.id and not item.version) or (latest and item.version == latest))
            db.execute(
                "INSERT INTO resumes(owner,id,version,title,role,body) VALUES(?,?,?,?,?,?)",
                (user, rid, item.version + 1, item.title, item.role, item.body),
            )
        return resume(rid, item.version + 1, user)

    @app.delete("/api/resumes/{rid}")
    def remove_resume(rid: str, version: int, user: str = Depends(identity)):
        with connect(path) as db:
            check(
                db.execute(
                    """DELETE FROM resumes WHERE owner=? AND id=? AND
             (SELECT MAX(version) FROM resumes WHERE owner=? AND id=?)=?""",
                    (user, rid, user, rid, version),
                ).rowcount
            )
        return {"deleted": True}

    @app.get("/api/memories")
    def memories(user: str = Depends(identity)):
        with connect(path) as db:
            rows = db.execute(
                """SELECT m.id,m.source,m.number,m.quote,m.body,m.kind,m.status,m.created,m.updated,m.revision,i.title FROM memories m
                LEFT JOIN interviews i ON i.id=m.source AND i.owner_id=m.owner
                WHERE m.owner=? AND m.status!='forgotten' ORDER BY m.status='pending' DESC,m.updated DESC,m.rowid DESC""",
                (user,),
            )
            return [dict(row) for row in rows]

    @app.post("/api/memories")
    def save_memory(item: Memory, user: str = Depends(identity)):
        key = item.id or uuid4().hex
        with connect(path) as db:
            ensure(db, user)
            if item.id:
                check(
                    db.execute(
                        """UPDATE memories SET edited=CASE WHEN body!=? THEN 1 ELSE edited END,body=?,kind=?,status=?,revision=revision+1,updated=CURRENT_TIMESTAMP
                   WHERE id=? AND owner=? AND revision=? AND status!='forgotten' AND (source IS NULL OR kind=?)""",
                        (
                            item.body,
                            item.body,
                            item.kind,
                            item.status,
                            key,
                            user,
                            item.revision,
                            item.kind,
                        ),
                    ).rowcount
                )
            else:
                db.execute(
                    "INSERT INTO memories(id,owner,kind,body,status,created) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)",
                    (key, user, item.kind, item.body, item.status),
                )
        if item.id:
            recall.cleanup(cfg, user)
        return {"id": key}

    @app.delete("/api/memories/{key}")
    def forget(key: str, revision: int, user: str = Depends(identity)):
        with connect(path) as db:
            check(
                db.execute(
                    "UPDATE memories SET body='',evidence='',quote=NULL,number=NULL,status='forgotten',revision=revision+1 WHERE owner=? AND id=? AND revision=? AND status!='forgotten'",
                    (user, key, revision),
                ).rowcount
            )
            db.execute(
                "DELETE FROM memories WHERE owner=? AND id=? AND source IS NULL", (user, key)
            )
        recall.cleanup(cfg, user)
        return {"deleted": True}

    @app.get("/api/capabilities")
    def catalog(user: str = Depends(identity)):
        return capabilities(path, user)

    @app.post("/api/capabilities/builtin/{name}")
    def toggle(name: str, item: Toggle, user: str = Depends(identity)):
        if name not in BUILTINS:
            raise HTTPException(404, "未知工具")
        with connect(path) as db:
            ensure(db, user)
            if item.enabled:
                db.execute("DELETE FROM disabled_tools WHERE owner=? AND name=?", (user, name))
            else:
                db.execute("INSERT OR IGNORE INTO disabled_tools VALUES(?,?)", (user, name))
        return {"enabled": item.enabled}

    @app.post("/api/capabilities/discover")
    def probe(item: Endpoint, user: str = Depends(identity)):
        return discover(cfg, item.url)

    @app.post("/api/capabilities")
    def register(item: Extension, user: str = Depends(identity)):
        if item.kind == "mcp":
            if (
                item.stage not in ("generate", "review")
                or not item.signature
                or not item.tool
                or len(item.body) > 500
            ):
                raise HTTPException(422, "请先发现并选择只读工具。")
            if item.enabled:
                check(
                    any(
                        t["signature"] == item.signature and t["tool"] == item.tool
                        for t in discover(cfg, item.body)
                    )
                )
        elif item.tool or item.signature:
            raise HTTPException(422, "Skill 仅支持文本。")
        key = item.id or uuid4().hex
        try:
            with connect(path) as db:
                ensure(db, user)
                if item.kind == "skill" and item.enabled:
                    n, size = db.execute(
                        """SELECT count(*),coalesce(sum(length(body)),0) FROM extensions
                        WHERE owner=? AND kind='skill' AND stage=? AND enabled=1 AND id!=?""",
                        (user, item.stage, key),
                    ).fetchone()
                    if n >= 4 or size + len(item.body) > 6000:
                        raise HTTPException(
                            422,
                            "同一阶段最多启用 4 条 Skill，合计不超过 6000 字。请缩短指令或暂停其他 Skill。",
                        )
                values = (
                    item.name,
                    item.stage,
                    item.body,
                    item.tool,
                    item.signature,
                    int(item.enabled),
                    key,
                    user,
                    item.kind,
                )
                if item.id:
                    check(
                        db.execute(
                            """UPDATE extensions SET name=?,stage=?,body=?,tool=?,signature=?,enabled=?,revision=revision+1
                     WHERE id=? AND owner=? AND kind=? AND revision=?""",
                            (*values, item.revision),
                        ).rowcount
                    )
                else:
                    db.execute(
                        """INSERT INTO extensions(name,stage,body,tool,signature,enabled,id,owner,kind)
                       VALUES(?,?,?,?,?,?,?,?,?)""",
                        values,
                    )
        except sqlite3.IntegrityError:
            raise HTTPException(409, "同类扩展名称已存在。") from None
        return {"id": key}

    @app.delete("/api/capabilities/{key}")
    def remove(key: str, revision: int, user: str = Depends(identity)):
        with connect(path) as db:
            check(
                db.execute(
                    "DELETE FROM extensions WHERE id=? AND owner=? AND revision=?",
                    (key, user, revision),
                ).rowcount
            )
        return {"deleted": True}
