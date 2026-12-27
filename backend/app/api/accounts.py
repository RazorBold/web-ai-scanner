"""Akun operator dan supervisor, dikelola admin. Perubahannya lewat fungsi database di migrasi 009."""
import uuid
from typing import Literal

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.concurrency import run_in_threadpool

from app.api.auth import get_current_user, hasher
from app.core.limits import login_guard

router = APIRouter(prefix="/api/accounts", tags=["accounts"])


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)


class PasswordIn(Strict):
    password: str = Field(min_length=12, max_length=200)


class AccountIn(PasswordIn):
    login: str = Field(pattern=r"^[a-z0-9._-]{3,40}$")
    display_name: str = Field(max_length=80)
    role: Literal["OPERATOR", "SUPERVISOR"]

    @field_validator("display_name")
    @classmethod
    def readable(cls, value: str) -> str:
        value = value.strip()
        if not value or not value.isprintable():
            raise ValueError("Nama kosong atau berisi karakter yang tidak terlihat")
        return value


class StatusIn(Strict):
    active: bool


async def get_admin(user: dict = Depends(get_current_user)) -> dict:
    if not any(grant["role_code"] == "ADMIN" for grant in user["grants"]):
        raise HTTPException(status_code=403, detail="Hanya admin yang boleh mengelola akun")
    return user


async def read_accounts(conn, user: dict) -> list[dict]:
    sites = [grant["site_id"] for grant in user["grants"] if grant["role_code"] == "ADMIN"]
    cursor = await conn.execute(
        """SELECT u.id, u.login_key, u.display_name, u.status = 'ACTIVE' AS active,
            array_agg(DISTINCT g.role_code) AS roles,
            -- Akun tanpa password (pemindai CCTV) tidak bisa dipakai login
            EXISTS (SELECT FROM local_credentials c WHERE c.user_id = u.id) AS can_sign_in
        FROM users u JOIN access_grants g ON g.user_id = u.id
        WHERE g.site_id = ANY(%s)
        GROUP BY u.id, u.login_key, u.display_name, u.status
        ORDER BY u.status, lower(u.display_name), u.id""",
        (sites,),
    )
    return await cursor.fetchall()


async def change(request: Request, user: dict, sql: str, values: tuple) -> list[dict]:
    try:
        async with request.app.state.db_pool.connection() as conn:
            await conn.execute(sql, values)
            return await read_accounts(conn, user)
    except psycopg.errors.UniqueViolation:
        raise HTTPException(status_code=409, detail="Username sudah dipakai")
    except psycopg.errors.NoDataFound:
        raise HTTPException(status_code=404, detail="Akun ini tidak bisa diubah dari sini")
    except psycopg.errors.InsufficientPrivilege:
        raise HTTPException(status_code=403, detail="Hanya admin yang boleh mengelola akun")


@router.get("")
async def list_accounts(request: Request, user: dict = Depends(get_admin)):
    async with request.app.state.db_pool.connection() as conn:
        return await read_accounts(conn, user)


@router.post("", status_code=201)
async def add_account(body: AccountIn, request: Request, user: dict = Depends(get_admin)):
    password_hash = await run_in_threadpool(hasher.hash, body.password)
    return await change(request, user, "SELECT create_account(%s, %s, %s, %s, %s, %s)",
                        (user["id"], uuid.uuid4(), body.login, body.display_name, body.role, password_hash))


@router.post("/{account_id}/status")
async def set_status(account_id: uuid.UUID, body: StatusIn, request: Request, user: dict = Depends(get_admin)):
    return await change(request, user, "SELECT set_account_active(%s, %s, %s)",
                        (user["id"], account_id, body.active))


@router.post("/{account_id}/password")
async def reset_password(account_id: uuid.UUID, body: PasswordIn, request: Request, user: dict = Depends(get_admin)):
    password_hash = await run_in_threadpool(hasher.hash, body.password)
    accounts = await change(request, user, "SELECT reset_account_password(%s, %s, %s)",
                            (user["id"], account_id, password_hash))
    # Orang yang lupa password biasanya sudah salah berkali-kali; jangan disuruh menunggu lagi
    login_guard.clear(next((a["login_key"] for a in accounts if a["id"] == account_id), ""))
    return accounts
