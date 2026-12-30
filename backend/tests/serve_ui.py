"""Isolated, loopback-only server for running browser tests against the built UI."""

from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn
from fastapi.staticfiles import StaticFiles

from backend.app.config import ROOT, Settings
from backend.app.main import create_app


def serve():
    with TemporaryDirectory(prefix="echo-e2e-") as folder:
        root = Path(folder)
        app = create_app(
            Settings(
                _env_file=None,
                app_env="test",
                sqlite_path=root / "demo.sqlite3",
                chroma_dir=root / "chroma",
                upload_dir=root / "uploads",
                log_dir=root / "logs",
                otel_traces_exporter="none",
            )
        )
        app.mount("/", StaticFiles(directory=ROOT / "frontend" / "dist", html=True))
        uvicorn.run(app, host="127.0.0.1", port=18769, access_log=False)


if __name__ == "__main__":
    serve()
