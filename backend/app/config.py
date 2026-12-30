from pathlib import Path
from typing import Literal

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT / ".env.local",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
        validate_default=True,
    )
    # No public deployment until authentication and authorization are in place.
    app_env: Literal["development", "test"] = "development"
    sqlite_path: Path = Path("data/app.sqlite3")
    chroma_dir: Path = Path("data/chroma")
    upload_dir: Path = Path("data/uploads")
    log_dir: Path = Path("logs")
    log_level: Literal["INFO", "WARNING", "ERROR"] = "INFO"
    anonymized_telemetry: bool = False
    llm_provider: Literal["mock"] = "mock"
    llm_model: str = ""
    llm_api_key: SecretStr = SecretStr("")
    embedding_provider: Literal["mock"] = "mock"
    embedding_model: str = ""
    embedding_api_key: SecretStr = SecretStr("")
    asr_provider: Literal["mock"] = "mock"
    asr_api_key: SecretStr = SecretStr("")
    search_provider: Literal["mock"] = "mock"
    search_api_key: SecretStr = SecretStr("")
    otel_traces_exporter: Literal["none", "otlp"] = "none"
    otel_exporter_otlp_endpoint: str = ""

    @field_validator("anonymized_telemetry")
    @classmethod
    def enforce_private_mode(cls, value: bool) -> bool:
        if value:
            raise ValueError("Local mode requires ANONYMIZED_TELEMETRY=FALSE")
        return value

    @field_validator("sqlite_path", "chroma_dir", "upload_dir", "log_dir")
    @classmethod
    def absolute(cls, value: Path) -> Path:
        return (ROOT / value).resolve()
