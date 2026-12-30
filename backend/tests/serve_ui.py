"""Isolated, loopback-only server for running browser tests against the built UI."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import uvicorn
from fastapi.staticfiles import StaticFiles

from backend.app.config import ROOT, Settings
from backend.app.main import create_app
from backend.app.providers import Models, ProviderError


def serve():
    with TemporaryDirectory(prefix="echo-e2e-") as folder:
        root = Path(folder)
        # Only the isolated browser fixture can trigger the synthetic outage.
        attempts = set()

        def chat(self, system, content):
            data = json.loads(content)
            if "items" in data:
                return json.dumps({"summary": "模拟服务已汇总"})
            answer = data["answer"]
            if answer.startswith("retry-") and answer not in attempts:
                attempts.add(answer)
                raise ProviderError()
            return json.dumps(
                {
                    "grade": "可改进",
                    "finding": "需验证",
                    "quote": answer,
                    "suggestion": "补充验证",
                    "reference": "我会在相同流量下比较改造前后的性能，再检查错误率和资源消耗。这样能识别仅靠增加机器或牺牲可靠性换来的短期收益。",
                    "probe": "如何核实",
                }
            )

        app = create_app(
            Settings(
                _env_file=None,
                app_env="test",
                llm_provider="openai",
                llm_base_url="https://example.invalid",
                llm_model="test-model",
                llm_api_key="fixture",
                search_provider="tavily",
                search_api_key="fixture",
                sqlite_path=root / "demo.sqlite3",
                chroma_dir=root / "chroma",
                upload_dir=root / "uploads",
                log_dir=root / "logs",
                otel_traces_exporter="none",
            )
        )
        app.mount("/", StaticFiles(directory=ROOT / "frontend" / "dist", html=True))
        with patch.object(Models, "chat", chat):
            uvicorn.run(app, host="127.0.0.1", port=18769, access_log=False)


if __name__ == "__main__":
    serve()
