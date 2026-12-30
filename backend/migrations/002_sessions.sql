CREATE TABLE sessions (
    interview_id TEXT PRIMARY KEY REFERENCES interviews(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL CHECK(json_valid(state)),
    updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TABLE steps (
    seq INTEGER PRIMARY KEY,
    interview_id TEXT NOT NULL REFERENCES sessions(interview_id) ON DELETE CASCADE,
    run_id TEXT NOT NULL,
    trace_id TEXT NOT NULL,
    span_id TEXT NOT NULL,
    name TEXT NOT NULL,
    question_no INTEGER,
    started TEXT NOT NULL,
    duration_ms INTEGER,
    status TEXT NOT NULL,
    tool TEXT NOT NULL,
    summary TEXT NOT NULL,
    tokens INTEGER
) STRICT;
CREATE INDEX session_steps ON steps(interview_id, seq);

CREATE TABLE session_reports (
    interview_id TEXT NOT NULL REFERENCES sessions(interview_id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    report TEXT NOT NULL CHECK(json_valid(report)),
    PRIMARY KEY(interview_id,version)
) STRICT;
