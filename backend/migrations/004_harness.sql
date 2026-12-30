ALTER TABLE steps ADD COLUMN parent_seq INTEGER;
ALTER TABLE steps ADD COLUMN detail TEXT NOT NULL DEFAULT '{}';
ALTER TABLE memories ADD COLUMN created TEXT;
ALTER TABLE memories ADD COLUMN edited INTEGER NOT NULL DEFAULT 0;
ALTER TABLE memories ADD COLUMN evidence TEXT NOT NULL DEFAULT '';
UPDATE memories SET created=updated,status=CASE WHEN status='pending' THEN 'active' ELSE status END;
CREATE TABLE vector_jobs(
 owner TEXT NOT NULL, memory TEXT PRIMARY KEY, revision INTEGER NOT NULL, action TEXT NOT NULL
) STRICT;
INSERT INTO vector_jobs SELECT owner,id,revision,'upsert' FROM memories WHERE status='active';
CREATE TRIGGER memory_added AFTER INSERT ON memories WHEN new.status='active' BEGIN
 INSERT INTO vector_jobs VALUES(new.owner,new.id,new.revision,'upsert');
END;
CREATE TRIGGER memory_modified AFTER UPDATE ON memories BEGIN
 INSERT INTO vector_jobs VALUES(new.owner,new.id,new.revision,CASE WHEN new.status='active' THEN 'upsert' ELSE 'delete' END)
 ON CONFLICT(memory) DO UPDATE SET revision=excluded.revision,action=excluded.action;
END;
CREATE TRIGGER memory_removed AFTER DELETE ON memories BEGIN
 INSERT INTO vector_jobs VALUES(old.owner,old.id,old.revision+1,'delete')
 ON CONFLICT(memory) DO UPDATE SET revision=excluded.revision,action='delete';
END;
CREATE TABLE profiles (
 owner TEXT NOT NULL REFERENCES users(id), role TEXT NOT NULL, revision INTEGER NOT NULL,
 config TEXT NOT NULL CHECK(json_valid(config)), updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(owner,role)
) STRICT;
CREATE TABLE experiences (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), company TEXT NOT NULL, role TEXT NOT NULL,
 title TEXT NOT NULL, original TEXT NOT NULL, fingerprint TEXT NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(owner,company,role,fingerprint)
) STRICT;
CREATE TABLE bank_questions(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), prompt TEXT NOT NULL, normalized TEXT NOT NULL,
 UNIQUE(owner, normalized)
) STRICT;
CREATE TABLE occurrences (
 experience TEXT NOT NULL REFERENCES experiences(id) ON DELETE CASCADE,
 ordinal INTEGER NOT NULL, round TEXT NOT NULL, question TEXT NOT NULL REFERENCES bank_questions(id),
 answer TEXT NOT NULL, follow TEXT NOT NULL, line INTEGER NOT NULL, PRIMARY KEY(experience,ordinal)
) STRICT;
CREATE INDEX bank_lookup ON occurrences(question);
CREATE TABLE messages (
 session TEXT NOT NULL REFERENCES sessions(interview_id) ON DELETE CASCADE, question TEXT NOT NULL,
 seq INTEGER PRIMARY KEY, turn TEXT NOT NULL, speaker TEXT NOT NULL, body TEXT NOT NULL,
 recorded TEXT NOT NULL, revision INTEGER NOT NULL, UNIQUE(session,question,turn,speaker,revision)
) STRICT;
CREATE INDEX thread ON messages(session,seq);
