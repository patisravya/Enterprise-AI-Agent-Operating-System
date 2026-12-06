from functools import lru_cache
from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]
BACKEND_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DB_PATH = (BACKEND_ROOT / "contextos.db").as_posix()
DEFAULT_VECTOR_PATH = (BACKEND_ROOT / "chroma_data").as_posix()
DEV_FALLBACK_SECRET = "contextos-dev-secret-key-change-in-production-64chars"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=[str(PROJECT_ROOT / ".env"), str(BACKEND_ROOT / ".env")],
        env_file_encoding="utf-8",
        extra="ignore",
    )

    contextos_env: str = "development"
    contextos_secret_key: str = DEV_FALLBACK_SECRET
    contextos_database_url: str = f"sqlite:///{DEFAULT_DB_PATH}"
    contextos_vector_dir: str = DEFAULT_VECTOR_PATH
    contextos_cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    redis_url: str = "redis://localhost:6379/0"

    nvidia_api_key: str = ""
    nvidia_base_url: str = "https://integrate.api.nvidia.com/v1"
    nvidia_default_model: str = "nvidia/nemotron-3.5-lightning-30b-a3b"
    nvidia_embedding_model: str = "nvidia/nv-embedqa-e5-v5"
    local_embedding_model: str = "BAAI/bge-small-en-v1.5"

    otel_service_name: str = "contextos-backend"
    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 7
    rate_limit_default: str = "120/minute"
    rate_limit_auth: str = "25/minute"

    @property
    def nvidia_configured(self) -> bool:
        return bool(self.nvidia_api_key and self.nvidia_api_key.strip())

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.contextos_cors_origins.split(",") if o.strip()]

    def validate_production_security(self) -> None:
        if self.contextos_env.lower() == "production":
            if self.contextos_secret_key == DEV_FALLBACK_SECRET or len(self.contextos_secret_key) < 32:
                raise RuntimeError(
                    "SECURITY ERROR: CONTEXTOS_SECRET_KEY must be set to a strong >=32-char secret in production."
                )
            if "*" in self.cors_origins_list:
                raise RuntimeError(
                    "SECURITY ERROR: Wildcard CORS origin '*' is forbidden in production."
                )


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    s.validate_production_security()
    return s
