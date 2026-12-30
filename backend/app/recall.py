"""SQLite is authoritative. Chroma only stores derived vectors and revision tags."""

import re
from hashlib import sha256
from threading import Lock

from .db import connect
from .materials import redact

index_lock = Lock()


def collection(cfg):
    import chromadb
    from chromadb.config import Settings

    token = sha256(cfg.embedding_model.encode()).hexdigest()[:16]
    return chromadb.PersistentClient(
        path=str(cfg.chroma_dir), settings=Settings(anonymized_telemetry=False)
    ).get_or_create_collection(
        "memory-v1-" + token, embedding_function=None, metadata={"hnsw:space": "cosine"}
    )


def cleanup(cfg, user):
    if not (cfg.chroma_dir / "chroma.sqlite3").exists():
        return
    try:
        with index_lock, connect(cfg.sqlite_path) as db:
            client = collection(cfg)
            jobs = list(
                db.execute("SELECT memory,revision FROM vector_jobs WHERE owner=?", (user,))
            )
            if jobs:
                client.delete(ids=[r[0] for r in jobs])
                db.executemany(
                    "DELETE FROM vector_jobs WHERE owner=? AND memory=? AND revision=? AND action='delete'",
                    [(user, *r) for r in jobs],
                )
    except Exception:
        # Durable jobs retry the cleanup before any subsequent retrieval.
        return


def terms(text):
    text = text.lower()
    return set(re.findall(r"[a-z0-9+#]{2,}", text) + re.findall(r"(?=([\u4e00-\u9fff]{2}))", text))


def validate(run, rows):
    with connect(run.cfg.sqlite_path) as db:
        for r in rows:
            if not db.execute(
                "SELECT 1 FROM memories WHERE id=? AND owner=? AND revision=? AND status='active'",
                (r["id"], run.owner, r["revision"]),
            ).fetchone():
                raise ValueError("Stale memory")


def semantic(run, rows, query):
    cfg = run.cfg
    with index_lock:
        c = collection(cfg)
        with connect(cfg.sqlite_path) as db:
            jobs = list(db.execute("SELECT * FROM vector_jobs WHERE owner=?", (run.owner,)))
        if jobs:
            c.delete(ids=[r["memory"] for r in jobs])
        present = c.get(ids=list(rows), include=["metadatas"])
        versions = {
            k: v["revision"]
            for k, v in zip(present["ids"], present["metadatas"] or [], strict=True)
        }
        stale = [r for k, r in rows.items() if versions.get(k) != r["revision"]]
        for offset in range(0, len(stale), 16):
            batch = stale[offset : offset + 16]
            validate(run, batch)
            vectors = run.models.embed([redact(r["body"]) for r in batch])
            c.upsert(
                ids=[r["id"] for r in batch],
                embeddings=vectors,
                metadatas=[dict(owner=run.owner, revision=r["revision"]) for r in batch],
            )
        with connect(cfg.sqlite_path) as db:
            db.executemany(
                "DELETE FROM vector_jobs WHERE owner=? AND memory=? AND revision=? AND action=?",
                [
                    (r["owner"], r["memory"], r["revision"], r["action"])
                    for r in jobs
                    if r["action"] == "delete" or r["memory"] in rows
                ],
            )
        vec = run.models.embed([query])[0]
        candidates = c.query(
            query_embeddings=[vec],
            where={"owner": run.owner},
            n_results=min(len(rows), 14),
            include=["metadatas"],
        )
        keys = [
            k
            for k, v in zip(candidates["ids"][0], (candidates["metadatas"] or [[]])[0], strict=True)
            if k in rows and v["revision"] == rows[k]["revision"]
        ]
        if not keys:
            return []
        validate(run, [rows[k] for k in keys])
        indices = run.models.rerank(query, [redact(rows[k]["body"]) for k in keys])
        return [keys[i] for i in indices]


def retrieve(run, profile, stage, action):
    s = run.s
    query = redact(" ".join([s["role"], s["round"], " ".join(s["projects"]), s["jd"][:500]]))[:800]
    keys = terms(query)
    with run.step("长期记忆召回", "SQLite") as e:
        with connect(run.cfg.sqlite_path) as db:
            rows = {
                r["id"]: dict(r)
                for r in db.execute(
                    """SELECT id,body,revision,kind FROM memories WHERE owner=? AND status='active'
            AND (source IS NULL OR source!=?) ORDER BY updated DESC,rowid DESC LIMIT 500""",
                    (run.owner, run.sid),
                )
                if stage == "generate" or r["kind"] != "能力观察"
            }
        ranked = sorted(
            rows,
            key=lambda k: (
                len(keys & terms(rows[k]["body"])) + (1 if rows[k]["kind"] == "面试偏好" else 0)
            ),
            reverse=True,
        )
        ranked = [
            k for k in ranked if keys & terms(rows[k]["body"]) or rows[k]["kind"] == "面试偏好"
        ]
        method = "关键词"
        if profile.semantic and rows:
            try:
                with run.step("向量召回与重排", "Chroma · SiliconFlow") as v:
                    if not run.models.search_ready:
                        raise ValueError
                    result = semantic(run, rows, query)
                    ranked = list(dict.fromkeys(result + ranked))
                    v["summary"] = f"向量候选 {len(result)} 条"
                    method = "向量与关键词"
            except Exception:
                e["status"] = "降级"
                method = "语义服务不可用，回退关键词"
        tokens = [k + "@" + str(rows[k]["revision"]) for k in ranked]
        action.memory_ids = list(dict.fromkeys([*action.memory_ids, *tokens]))[:5]
        e["summary"] = f"{method} · {len(action.memory_ids)} 条候选，使用前复查版本"
