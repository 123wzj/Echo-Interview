"""Private experience documents, normalized questions and ordered occurrences."""

import re
import unicodedata
from hashlib import sha256
from uuid import uuid4

from fastapi import Depends, HTTPException
from pydantic import Field

from . import materials
from .db import connect
from .management import Input, ensure

ROUND = re.compile(
    r"^(?:第?[一二三四五六七八九十\d]+轮(?:技术|综合|HR|业务|主管|交叉)?面?试?|(?:技术|业务|交叉|综合|HR|主管|经理|总监|算法|项目|终|初|人事|老板|部门|总裁)?[一二三四五六七八九十\d]*面(?:试)?|HR|终轮)(?:\s*[（(【:：\-· ].*)?$",
    re.I,
)


def normalize(t):
    return re.sub(r"[\s?。！，,.！!：:]+", "", unicodedata.normalize("NFKC", t).casefold())


class Doc(Input):
    title: str = Field(min_length=1, max_length=120)
    original: str = Field(min_length=1, max_length=80000)


class Occurrence(Input):
    prompt: str = Field(min_length=1, max_length=5000)
    answer: str = Field(default="", max_length=4000)
    follow: str = Field(default="", max_length=3000)
    round: str = Field(min_length=1, max_length=60)
    line: int = Field(ge=1)


class Import(Doc):
    company: str = Field(min_length=1, max_length=60)
    role: str = Field(min_length=1, max_length=60)
    rows: list[Occurrence] = Field(min_length=1, max_length=300)


def preview(text):
    groups = [("未标注", 0, [])]
    for number, line in enumerate(text.splitlines(), 1):
        title = line.strip("*#> 【】\t-:：")
        if len(title) <= 60 and title != "面" and ROUND.fullmatch(title):
            groups.append((title, number, []))
        else:
            # Numbered prompts in experience lists often have no question mark.
            line = re.sub(r"^\s*(?:[-*]\s+|\d{1,3}[.、)）]\s*)", "问：", line)
            groups[-1][2].append(line)
    out = []
    for label, start, lines in groups:
        for q in materials.parse("\n".join(lines)):
            if normalize(q["prompt"]):
                out.append(
                    dict(
                        round=label,
                        line=start + q["line"],
                        prompt=q["prompt"],
                        answer=q["answer"] or q["note"],
                        follow=q["follow"],
                    )
                )
    return out


def install(app, cfg, identity):
    path = cfg.sqlite_path

    @app.post("/api/experiences/preview")
    def parse(doc: Doc, user: str = Depends(identity)):
        return preview(doc.original)

    @app.post("/api/experiences")
    def save(doc: Import, user: str = Depends(identity)):
        fingerprint = sha256(doc.original.encode()).hexdigest()
        with connect(path) as db:
            ensure(db, user)
            existing = db.execute(
                "SELECT id FROM experiences WHERE owner=? AND company=? AND role=? AND fingerprint=?",
                (user, doc.company, doc.role, fingerprint),
            ).fetchone()
            if existing:
                return dict(id=existing[0], duplicate=True, added=0)
            eid = uuid4().hex
            db.execute(
                "INSERT INTO experiences(id,owner,company,role,title,original,fingerprint) VALUES(?,?,?,?,?,?,?)",
                (eid, user, doc.company, doc.role, doc.title, doc.original, fingerprint),
            )
            seen = set()
            added = 0
            length = len(doc.original.splitlines())
            for index, row in enumerate(doc.rows, 1):
                key = normalize(row.prompt)
                if not key or row.line > length:
                    raise HTTPException(422, "请检查题目内容和行号。")
                if (row.round, key, row.answer, row.follow) in seen:
                    continue
                seen.add((row.round, key, row.answer, row.follow))
                added += db.execute(
                    "INSERT OR IGNORE INTO bank_questions VALUES(?,?,?,?)",
                    (uuid4().hex, user, row.prompt, key),
                ).rowcount
                qid = db.execute(
                    "SELECT id FROM bank_questions WHERE owner=? AND normalized=?", (user, key)
                ).fetchone()[0]
                db.execute(
                    "INSERT INTO occurrences VALUES(?,?,?,?,?,?,?)",
                    (eid, index, row.round, qid, row.answer, row.follow, row.line),
                )
        return dict(id=eid, duplicate=False, added=added, occurrences=len(seen))

    @app.get("/api/experiences")
    def all_docs(user: str = Depends(identity)):
        with connect(path) as db:
            docs = {}
            for row in db.execute(
                """SELECT e.id,e.title,e.company,e.role,e.created,o.ordinal,o.question,q.prompt,o.round,o.answer,o.follow,o.line
              FROM experiences e JOIN occurrences o ON e.id=o.experience JOIN bank_questions q ON q.id=o.question
              WHERE e.owner=? AND q.owner=? ORDER BY e.rowid DESC,o.ordinal""",
                (user, user),
            ):
                docs.setdefault(
                    row["id"],
                    dict(
                        id=row["id"],
                        title=row["title"],
                        company=row["company"],
                        role=row["role"],
                        created=row["created"],
                        rows=[],
                    ),
                )["rows"].append(
                    {
                        **{
                            k: row[k]
                            for k in ("prompt", "question", "round", "answer", "follow", "line")
                        },
                        "occurrence": row["id"] + "@" + str(row["ordinal"]),
                    }
                )
            return list(docs.values())

    @app.get("/api/experiences/{eid}")
    def raw(eid: str, user: str = Depends(identity)):
        with connect(path) as db:
            row = db.execute(
                "SELECT original FROM experiences WHERE id=? AND owner=?", (eid, user)
            ).fetchone()
            if not row:
                raise HTTPException(404, "找不到面经")
            return dict(row)

    @app.delete("/api/experiences/{eid}")
    def remove(eid: str, user: str = Depends(identity)):
        with connect(path) as db:
            if not db.execute(
                "DELETE FROM experiences WHERE id=? AND owner=?", (eid, user)
            ).rowcount:
                raise HTTPException(404, "找不到面经")
            db.execute(
                "DELETE FROM bank_questions WHERE owner=? AND NOT EXISTS(SELECT 1 FROM occurrences WHERE question=bank_questions.id)",
                (user,),
            )
        return {"deleted": True}


def selected(path, user, ids):
    result = []
    with connect(path) as db:
        for key in dict.fromkeys(ids):
            doc, sep, ordinal = key.partition("@")
            row = db.execute(
                """SELECT q.prompt, e.company,e.role,o.round FROM bank_questions q
                JOIN occurrences o ON o.question=q.id JOIN experiences e ON e.id=o.experience
                WHERE (q.id=? OR (e.id=? AND o.ordinal=?)) AND q.owner=? AND e.owner=? ORDER BY e.rowid DESC,o.ordinal LIMIT 1""",
                (key, doc if sep else "", ordinal, user, user),
            ).fetchone()
            if not row:
                raise HTTPException(409, "面经已变更，请刷新重选。")
            result.append(
                dict(
                    id=key,
                    title=f"{row['company']} · {row['role']} · {row['round']}",
                    text=row["prompt"],
                    url="",
                )
            )
    return result
