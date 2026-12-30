CREATE TABLE users (
    id TEXT PRIMARY KEY NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TABLE interviews (
    id TEXT PRIMARY KEY NOT NULL,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('review','practice')),
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 80),
    request_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE(owner_id, request_id)
) STRICT;

CREATE INDEX owner_timeline ON interviews(owner_id,created_at DESC);

CREATE TABLE questions (
    id TEXT PRIMARY KEY NOT NULL,
    interview_id TEXT NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK(position>=1),
    prompt TEXT NOT NULL,
    answer TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
    UNIQUE(interview_id,position)
) STRICT;

CREATE TABLE observations (
    id TEXT PRIMARY KEY NOT NULL,
    question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    policy_version TEXT NOT NULL,
    finding TEXT NOT NULL,
    suggestion TEXT NOT NULL,
    evidence TEXT NOT NULL,
    trace_id TEXT NOT NULL CHECK(length(trace_id)=32),
    UNIQUE(question_id, revision, policy_version)
) STRICT;
