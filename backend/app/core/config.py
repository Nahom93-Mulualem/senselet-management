from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_DIR.parent


class Settings(BaseSettings):
    """Application configuration loaded from environment or .env for offline LAN deployment."""

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "CDADMS"
    APP_VERSION: str = "1.0.0"
    APP_ENV: str = "development"
    API_V1_PREFIX: str = "/api/v1"

    DATABASE_URL: str = "postgresql+psycopg://postgres:postgres@localhost:5432/cdadms"
    STORAGE_ROOT: Path = PROJECT_ROOT / "storage"

    SESSION_COOKIE_NAME: str = "cdadms_session"
    SESSION_TTL_HOURS: int = 12
    SESSION_COOKIE_SECURE: bool = False
    SESSION_COOKIE_SAMESITE: str = "lax"

    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    OCR_CONFIDENCE_THRESHOLD: float = 65.0
    MAX_UPLOAD_SIZE_MB: int = 100
    TESSERACT_CMD: str = ""
    PG_BIN_DIR: str = ""
    BACKUP_SECONDARY_DIR: str = ""

    @property
    def cors_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @field_validator("STORAGE_ROOT", mode="before")
    @classmethod
    def resolve_storage_root(cls, value: object) -> Path:
        path = Path(str(value))
        if not path.is_absolute():
            path = (BACKEND_DIR / path).resolve()
        return path


@lru_cache
def get_settings() -> Settings:
    return Settings()
