from pathlib import Path

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    db_host: str = "scanner-db"
    db_port: int = 5432
    db_name: str = "scanner"
    db_user: str = "scanner_runtime"
    db_password_file: Path = Path("/run/secrets/scanner_runtime_password")
    cookie_secure: bool = True
    file_dir: Path = Path("/data/files")
    video_host: str = "cctv-video"

    def read_db_password(self) -> str:
        return self.db_password_file.read_text(encoding="utf-8").strip()


settings = Settings()
