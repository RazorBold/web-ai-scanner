import sys
import uuid
from getpass import getpass
from pathlib import Path

import psycopg
from argon2 import PasswordHasher

from app.core.config import settings

SITE_CODE = "PRIOK"
SITE_NAME = "Depo Tanjung Priok"
LOGIN_KEY = "admin"
DISPLAY_NAME = "Administrator"
SECRET_FILE = Path("/run/secrets/bootstrap_password")


def main() -> None:
    password = getpass("Password admin baru (minimal 12 karakter): ")
    if len(password) < 12:
        sys.exit("BATAL: password kurang dari 12 karakter")
    if getpass("Ulangi password: ") != password:
        sys.exit("BATAL: kedua password tidak sama")

    site_id, user_id = uuid.uuid4(), uuid.uuid4()

    with psycopg.connect(
        host=settings.db_host,
        port=settings.db_port,
        dbname=settings.db_name,
        user="postgres",
        password=SECRET_FILE.read_text(encoding="utf-8").strip(),
        options="-c search_path=scanner",
    ) as conn:
        if conn.execute("SELECT 1 FROM users LIMIT 1").fetchone():
            sys.exit("BATAL: sudah ada akun di database")

        conn.execute(
            "INSERT INTO sites (id, code, name) VALUES (%s, %s, %s)",
            (site_id, SITE_CODE, SITE_NAME),
        )
        conn.execute(
            "INSERT INTO users (id, login_key, display_name) VALUES (%s, %s, %s)",
            (user_id, LOGIN_KEY, DISPLAY_NAME),
        )
        conn.execute(
            "INSERT INTO local_credentials (user_id, password_hash) VALUES (%s, %s)",
            (user_id, PasswordHasher().hash(password)),
        )
        conn.execute(
            "INSERT INTO user_roles (user_id, role_code) VALUES (%s, 'ADMIN')",
            (user_id,),
        )
        conn.execute(
            "INSERT INTO access_grants (id, user_id, role_code, site_id) "
            "VALUES (%s, %s, 'ADMIN', %s)",
            (uuid.uuid4(), user_id, site_id),
        )

    print("ADMIN BERHASIL DIBUAT")


if __name__ == "__main__":
    main()
