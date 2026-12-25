"""Tambah satu akun petugas atau supervisor di lokasi yang sudah ada."""
import re
import sys
import uuid
from getpass import getpass
from pathlib import Path

import psycopg
from argon2 import PasswordHasher

from app.core.config import settings

SITE_CODE = "PRIOK"
SECRET_FILE = Path("/run/secrets/bootstrap_password")
ROLES = {"1": "OPERATOR", "2": "SUPERVISOR"}


def main() -> None:
    login = input("Username (huruf kecil, angka, titik): ").strip().lower()
    if not re.fullmatch(r"[a-z0-9._-]{3,40}", login):
        sys.exit("BATAL: username harus 3 sampai 40 huruf atau angka tanpa spasi")
    name = input("Nama lengkap: ").strip()
    if not name:
        sys.exit("BATAL: nama masih kosong")
    role = ROLES.get(input("Peran, ketik 1 untuk petugas atau 2 untuk supervisor: ").strip())
    if role is None:
        sys.exit("BATAL: peran harus 1 atau 2")
    password = getpass("Password (minimal 12 karakter, tidak terlihat saat diketik): ")
    if len(password) < 12:
        sys.exit("BATAL: password kurang dari 12 karakter")
    if getpass("Ulangi password: ") != password:
        sys.exit("BATAL: kedua password tidak sama")

    with psycopg.connect(
        host=settings.db_host,
        port=settings.db_port,
        dbname=settings.db_name,
        user="postgres",
        password=SECRET_FILE.read_text(encoding="utf-8").strip(),
        options="-c search_path=scanner",
    ) as conn:
        site = conn.execute("SELECT id FROM sites WHERE code = %s", (SITE_CODE,)).fetchone()
        if site is None:
            sys.exit(f"BATAL: lokasi {SITE_CODE} tidak ada")
        if conn.execute("SELECT 1 FROM users WHERE login_key = %s", (login,)).fetchone():
            sys.exit(f"BATAL: username {login} sudah dipakai")

        user_id = uuid.uuid4()
        conn.execute("INSERT INTO users (id, login_key, display_name) VALUES (%s, %s, %s)",
                     (user_id, login, name))
        conn.execute("INSERT INTO local_credentials (user_id, password_hash) VALUES (%s, %s)",
                     (user_id, PasswordHasher().hash(password)))
        conn.execute("INSERT INTO user_roles (user_id, role_code) VALUES (%s, %s)", (user_id, role))
        conn.execute("INSERT INTO access_grants (id, user_id, role_code, site_id) VALUES (%s, %s, %s, %s)",
                     (uuid.uuid4(), user_id, role, site[0]))

    print(f"AKUN {login} BERHASIL DIBUAT SEBAGAI {role}")


if __name__ == "__main__":
    main()
