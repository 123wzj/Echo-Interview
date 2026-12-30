CREATE TABLE resumes (
    id TEXT NOT NULL,
    owner TEXT NOT NULL REFERENCES users(id),
    version INTEGER NOT NULL,
    title TEXT NOT NULL,
    role TEXT NOT NULL,
    body TEXT NOT NULL,
    updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(owner,id,version)
) STRICT;
CREATE TABLE memories (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending','active','paused','forgotten')),
    source TEXT REFERENCES sessions(interview_id) ON DELETE CASCADE,
    question TEXT,
    number INTEGER,
    quote TEXT,
    revision INTEGER NOT NULL DEFAULT 1,
    updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(owner,source,question)
) STRICT;
CREATE INDEX memory_owner ON memories(owner,status);
CREATE TABLE extensions (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK(kind IN ('skill','mcp')),
    name TEXT NOT NULL,
    stage TEXT NOT NULL,
    body TEXT NOT NULL,
    tool TEXT NOT NULL,
    signature TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    UNIQUE(owner,kind,name)
) STRICT;
CREATE TABLE disabled_tools (
    owner TEXT NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    PRIMARY KEY(owner,name)
) STRICT;
