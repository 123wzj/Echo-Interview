"""Verify embedded Chroma in disposable processes without loading an embedding model."""

import os
import subprocess
import sys

SCRIPT = """
import sys
import chromadb

client = chromadb.PersistentClient(path=sys.argv[1])
collection = client.get_or_create_collection("synthetic-v1", embedding_function=None)
if sys.argv[2] == "write":
    for _ in range(2):
        collection.upsert(ids=["a","b","c"],
                          embeddings=[[1.,0.], [0.,1.], [1.,0.]],
                          metadatas=[{"owner":"local"},{"owner":"local"},{"owner":"other"}])
    assert collection.count() == 3
else:
    result = collection.query(query_embeddings=[[1.,0.]],where={"owner":"local"},n_results=2)
    assert result["ids"]==[["a","b"]]
    collection.delete(ids=["a"])
    assert collection.count()==2
"""


def test_chroma_restart(tmp_path):
    for stage in ("write", "read"):
        subprocess.run(
            [sys.executable, "-c", SCRIPT, str(tmp_path / "index"), stage],
            env={**os.environ, "ANONYMIZED_TELEMETRY": "FALSE", "OTEL_SDK_DISABLED": "true"},
            cwd=tmp_path,
            check=True,
            timeout=60,
        )
