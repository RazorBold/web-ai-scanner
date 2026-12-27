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
    ocr_api_url: str = "http://kontainer-ocr-api:4444"
    damage_api_url: str = "http://damage-ocr:4445"
    # Pemindai otomatis: arah=sisi:nama kamera. Jalur dipisah titik koma.
    gate_lanes: str = ("At Exit=REAR:rear,LEFT:left,RIGHT:right,TOP:top;"
                       "At Entry=REAR:entry_rear,LEFT:entry_left,RIGHT:entry_right,TOP:entry_top")

    @property
    def scanner_dir(self) -> Path:
        """Antrean dan tanda hidup pemindai, satu volume dengan foto."""
        return self.file_dir / "pemindai"

    def read_db_password(self) -> str:
        return self.db_password_file.read_text(encoding="utf-8").strip()


settings = Settings()
