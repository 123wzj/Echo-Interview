"""Append-only changes plus bounded extractive summaries derived from current revisions."""

import json
from datetime import UTC, datetime
from uuid import uuid4


def now():
    return datetime.now(UTC).isoformat()


def replies(q):
    return [q.get("answer", ""), *[t["answer"] for t in q.get("turns", [])]]


def append_probe(q, probe):
    if not q.get("turns") and q.get("follow"):
        q["turns"] = [dict(id=uuid4().hex, prompt=q["follow"], answer="", at=None)]
    q.setdefault("turns", []).append(dict(id=uuid4().hex, prompt=probe, answer="", at=now()))
    q["follow"] = "\n".join(t["prompt"] for t in q["turns"])


def update_turns(q, answers):
    for t in q.get("turns", []):
        if t["id"] in answers and answers[t["id"]] != t["answer"]:
            t.update(answer=answers[t["id"]], answered_at=now())


def save(db, run):
    if run.s["kind"] == "review" or run.s["status"] not in ("作答中", "已完成", "部分失败"):
        return
    previous = {
        (r["question"], r["turn"], r["speaker"]): r["body"]
        for r in db.execute("SELECT * FROM messages WHERE session=? ORDER BY seq", (run.sid,))
    }
    for q in run.s["items"]:
        question = q.get("question_id")
        if not question:
            continue
        for t in [
            dict(id="main", prompt=q["prompt"], answer=q.get("answer", "")),
            *q.get("turns", []),
        ]:
            for speaker, key in [("interviewer", "prompt"), ("candidate", "answer")]:
                value = t[key]
                if previous.get((question, t["id"], speaker), "") == value:
                    continue
                db.execute(
                    """INSERT INTO messages(session,question,turn,speaker,body,recorded,revision)
                    VALUES(?,?,?,?,?,?,?)""",
                    (run.sid, question, t["id"], speaker, value, now(), run.s["revision"] + 1),
                )


def size(value):
    from .profiles import estimate

    return estimate(json.dumps(value, ensure_ascii=False))


def excerpt(value, limit):
    if len(value) <= limit:
        return value
    return value[: limit // 2] + " … " + value[-limit // 2 :]


def history(run, idx):
    q = run.s["items"][idx]
    turns = q.get("turns", [])
    groups = []
    for j, item in enumerate(run.s["items"]):
        if j == idx or not item.get("answer"):
            continue
        for t in [
            dict(id="main", prompt=item["prompt"], answer=item["answer"]),
            *item.get("turns", []),
        ]:
            if t["answer"]:
                groups.append(dict(no=j + 1, ref=t["id"], question=t["prompt"], answer=t["answer"]))
    for t in turns:
        groups.append(dict(no=idx + 1, ref=t["id"], question=t["prompt"], answer=t["answer"]))
    payload = dict(
        prompt=q["prompt"],
        answer=q["answer"],
        prior_questions=q.get("follow", "") if not turns else turns[-1]["prompt"],
    )
    budget = run.policy("interviewer").budget
    recent = groups[-2:]
    older = groups[:-2]
    summary = []
    total = size([groups, payload])
    if older and (total > budget * 0.55 or len(groups) > 4):
        with run.step("历史对话摘要", "原文摘录", idx + 1) as event:
            for g in reversed(older):
                part = {
                    **g,
                    "question": excerpt(g["question"], 50),
                    "answer": excerpt(g["answer"], 100),
                }
                if size([part, *summary]) > budget * 0.18:
                    break
                summary.insert(0, part)
            event["summary"] = (
                f"历史 {len(older)} 轮 · 保留 {len(summary)} 组证据摘录，最近两轮优先"
            )
    else:
        recent = groups
    if size([recent, payload, summary]) > budget * 0.65:
        limit = max(80, budget // 18)
        recent = [
            {**g, "question": excerpt(g["question"], limit), "answer": excerpt(g["answer"], limit)}
            for g in recent
        ]
        payload["answer"] = excerpt(payload["answer"], limit * 2)
        payload["prompt"] = excerpt(payload["prompt"], limit)
        payload["prior_questions"] = excerpt(payload["prior_questions"], limit)
    run.s["context"] = {
        "question": idx + 1,
        "revision": run.s["revision"],
        "summary": summary,
        "rounds": len(groups),
        "recent": len(recent),
    }
    return {**payload, "history_summary": summary, "recent": recent}
