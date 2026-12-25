import hashlib
import secrets
import uuid
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from app.core.config import settings
from app.core.limits import login_guard

router = APIRouter(prefix="/api/auth", tags=["auth"])
COOKIE_NAME = "scanner_session"
IDLE = timedelta(hours=2)
MAXIMUM = timedelta(hours=12)
IDLE_REMEMBER = timedelta(days=7)
MAXIMUM_REMEMBER = timedelta(days=30)
hasher = PasswordHasher()
DUMMY_HASH = hasher.hash(secrets.token_hex(16))


def digest(token: str) -> bytes:
    return hashlib.sha256(token.encode("utf-8")).digest()


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


class LoginRequest(BaseModel):
    login: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=1, max_length=200)
    remember_me: bool = False


@router.post("/login")
async def login(body: LoginRequest, request: Request, response: Response):
    login_key = body.login.strip().lower()
    wait = login_guard.wait(login_key)
    if wait:
        raise HTTPException(status_code=429, detail="Terlalu banyak percobaan. Coba lagi beberapa menit lagi.",
                            headers={"Retry-After": str(wait)})
    # Dihitung sebelum password diperiksa, supaya permintaan serentak tidak lolos dari batas
    login_guard.fail(login_key)
    pool = request.app.state.db_pool
    async with pool.connection() as conn:
        cursor = await conn.execute(
            """SELECT u.id, u.display_name, u.status, u.security_version, c.password_hash
            FROM users u JOIN local_credentials c ON c.user_id = u.id
            WHERE u.login_key = %s""",
            (login_key,),
        )
        user = await cursor.fetchone()

    password_hash = user["password_hash"] if user else DUMMY_HASH
    valid = await run_in_threadpool(verify_password, password_hash, body.password)
    if user is None or not valid or user["status"] != "ACTIVE":
        raise HTTPException(status_code=401, detail="Login atau password salah")
    login_guard.clear(login_key)

    token = secrets.token_urlsafe(32)
    idle = IDLE_REMEMBER if body.remember_me else IDLE
    maximum = MAXIMUM_REMEMBER if body.remember_me else MAXIMUM
    async with pool.connection() as conn:
        await conn.execute(
            """INSERT INTO sessions (id, user_id, token_digest, csrf_key_id,
                security_version, idle_expires_at, absolute_expires_at, remember_me)
            VALUES (%s, %s, %s, 'samesite-lax-v1', %s,
                CURRENT_TIMESTAMP + %s, CURRENT_TIMESTAMP + %s, %s)""",
            (uuid.uuid4(), user["id"], digest(token),
             user["security_version"], idle, maximum, body.remember_me),
        )

    response.set_cookie(COOKIE_NAME, token, httponly=True, samesite="lax",
                        secure=settings.cookie_secure, path="/",
                        max_age=int(maximum.total_seconds()) if body.remember_me else None)
    return {"display_name": user["display_name"]}


async def get_current_user(request: Request) -> dict:
    token = request.cookies.get(COOKIE_NAME, "")
    # Pembaruan otomatis bukan aktivitas pengguna, jadi tidak memperpanjang masa login
    # Begitu juga potongan video live yang terus diminta pemutar video
    background = request.headers.get("x-background") == "1" or "/live/" in request.url.path
    async with request.app.state.db_pool.connection() as conn:
        cursor = await conn.execute(
            """UPDATE sessions s
            SET last_seen_at = GREATEST(s.last_seen_at, CURRENT_TIMESTAMP),
                idle_expires_at = CASE WHEN %s THEN s.idle_expires_at ELSE LEAST(s.absolute_expires_at,
                    GREATEST(s.idle_expires_at, CURRENT_TIMESTAMP + CASE WHEN s.remember_me THEN %s ELSE %s END)) END
            FROM users u
            WHERE s.token_digest = %s AND u.id = s.user_id
              AND s.revoked_at IS NULL AND u.status = 'ACTIVE'
              AND s.idle_expires_at > CURRENT_TIMESTAMP
              AND s.absolute_expires_at > CURRENT_TIMESTAMP
              AND s.security_version = u.security_version
            RETURNING u.id, u.login_key, u.display_name""",
            (background, IDLE_REMEMBER, IDLE, digest(token)),
        )
        user = await cursor.fetchone()
        if user is None:
            raise HTTPException(status_code=401, detail="Belum login")
        cursor = await conn.execute(
            """SELECT g.role_code, g.site_id, g.gate_id, t.name AS site_name
            FROM access_grants g JOIN sites t ON t.id = g.site_id
            WHERE g.user_id = %s AND t.enabled""",
            (user["id"],),
        )
        return {**user, "grants": await cursor.fetchall()}


@router.get("/me")
async def me(user: dict = Depends(get_current_user)):
    return user


@router.post("/logout")
async def logout(request: Request, response: Response):
    token = request.cookies.get(COOKIE_NAME, "")
    async with request.app.state.db_pool.connection() as conn:
        await conn.execute(
            """UPDATE sessions SET revoked_at = GREATEST(last_seen_at, CURRENT_TIMESTAMP)
            WHERE token_digest = %s AND revoked_at IS NULL""",
            (digest(token),),
        )
    response.delete_cookie(COOKIE_NAME, path="/")
    return {"status": "logged_out"}
