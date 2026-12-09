"""Configuration loaded only from environment variables or a local .env file."""
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", env_prefix="BRAINLOOP_", extra="ignore")

    env: str = "development"
    database_url: str = f"sqlite:///{(ROOT / 'data' / 'brainloop.db').as_posix()}"
    data_dir: Path = ROOT / "data"
    artifact_dir: Path = ROOT / "artifacts"
    random_seed: int = 20261205
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    nim_enabled: bool = False  # BL-010: external inference is explicit opt-in; deterministic is the release default
    nim_base_url: str = "https://integrate.api.nvidia.com/v1"
    nim_api_key: str | None = None
    nim_model: str = "meta/llama-3.1-8b-instruct"
    auto_seed_demo: bool = True
    log_level: str = "INFO"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    def ensure_directories(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        (self.data_dir / "synthetic").mkdir(exist_ok=True)
        (self.data_dir / "real").mkdir(exist_ok=True)
        (self.data_dir / "cache").mkdir(exist_ok=True)
        self.artifact_dir.mkdir(parents=True, exist_ok=True)
        (self.artifact_dir / "models").mkdir(exist_ok=True)


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_directories()
    return settings
