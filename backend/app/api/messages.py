"""Pesan petugas dan supervisor, serta pemberitahuan data baru untuk layar yang sedang terbuka."""
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from app.api.auth import get_current_user

router = APIRouter(prefix="/api", tags=["messages"])

# Lawan bicara: akun aktif di lokasi yang sama, dan salah satunya supervisor
CONTACTS = """SELECT DISTINCT ON (u.id) u.id, u.display_name, theirs.role_code, mine.site_id
    FROM access_grants mine
    JOIN access_grants theirs ON theirs.site_id = mine.site_id AND theirs.user_id <> mine.user_id
    JOIN sites t ON t.id = mine.site_id AND t.enabled
    JOIN users u ON u.id = theirs.user_id AND u.status = 'ACTIVE'
    WHERE mine.user_id = %(me)s
      AND mine.role_code IN ('SUPERVISOR', 'OPERATOR')
      AND theirs.role_code IN ('SUPERVISOR', 'OPERATOR')
      AND 'SUPERVISOR' IN (mine.role_code, theirs.role_code)
    ORDER BY u.id, theirs.role_code DESC"""


class MessageIn(BaseModel):
    body: str = Field(max_length=2000)
    inspection_id: uuid.UUID | None = None

    @field_validator("body")
    @classmethod
    def not_empty(cls, value: str) -> str:
        value = value.replace("\x00", "").strip()
        if not value:
            raise ValueError("Pesan masih kosong")
        return value


@router.get("/updates")
async def updates(request: Request, user: dict = Depends(get_current_user)):
    """Ringkasan kecil yang ditanya layar setiap beberapa detik. Data lengkap diambil hanya kalau berubah."""
    sites = [grant["site_id"] for grant in user["grants"]]
    async with request.app.state.db_pool.connection() as conn:
        cursor = await conn.execute(
            """SELECT concat_ws('/', count(*), sum(resource_version), max(updated_at)) AS scans
            FROM inspections WHERE site_id = ANY(%s)""",
            (sites,),
        )
        scans = (await cursor.fetchone())["scans"]
        cursor = await conn.execute(
            """SELECT concat_ws('/', count(*), count(read_at)) AS messages,
                count(*) FILTER (WHERE recipient_id = %(me)s AND read_at IS NULL) AS unread
            FROM messages WHERE %(me)s IN (sender_id, recipient_id)""",
            {"me": user["id"]},
        )
        counts = await cursor.fetchone()
        cursor = await conn.execute(
            """SELECT m.id, m.sender_id, u.display_name AS sender_name, left(m.body, 140) AS body
            FROM messages m JOIN users u ON u.id = m.sender_id
            WHERE m.recipient_id = %s AND m.read_at IS NULL
            ORDER BY m.created_at DESC, m.id DESC LIMIT 1""",
            (user["id"],),
        )
        return {"scans": scans, **counts, "latest": await cursor.fetchone()}


@router.get("/messages")
async def contacts(request: Request, user: dict = Depends(get_current_user)):
    async with request.app.state.db_pool.connection() as conn:
        cursor = await conn.execute(
            f"""SELECT c.id, c.display_name, c.role_code, last.body AS last_body,
                last.created_at AS last_at, last.sender_id = %(me)s AS last_mine,
                (SELECT count(*) FROM messages m WHERE m.sender_id = c.id
                    AND m.recipient_id = %(me)s AND m.read_at IS NULL) AS unread
            FROM ({CONTACTS}) c
            LEFT JOIN LATERAL (
                SELECT left(m.body, 140) AS body, m.created_at, m.sender_id FROM messages m
                WHERE (m.sender_id = c.id AND m.recipient_id = %(me)s)
                   OR (m.sender_id = %(me)s AND m.recipient_id = c.id)
                ORDER BY m.created_at DESC, m.id DESC LIMIT 1
            ) last ON true
            ORDER BY last.created_at DESC NULLS LAST, c.display_name""",
            {"me": user["id"]},
        )
        return await cursor.fetchall()


@router.get("/messages/{other_id}")
async def conversation(other_id: uuid.UUID, request: Request, user: dict = Depends(get_current_user)):
    """200 pesan terakhir, dari yang paling lama."""
    async with request.app.state.db_pool.connection() as conn:
        cursor = await conn.execute(
            """SELECT * FROM (
                SELECT m.id, m.sender_id <> %(other)s AS mine, m.body, m.created_at, m.read_at,
                    m.inspection_id, i.container_number
                FROM messages m LEFT JOIN inspections i ON i.id = m.inspection_id
                WHERE (m.sender_id = %(other)s AND m.recipient_id = %(me)s)
                   OR (m.sender_id = %(me)s AND m.recipient_id = %(other)s)
                ORDER BY m.created_at DESC, m.id DESC LIMIT 200
            ) recent ORDER BY created_at, id""",
            {"me": user["id"], "other": other_id},
        )
        return await cursor.fetchall()


@router.post("/messages/{other_id}", status_code=201)
async def send(other_id: uuid.UUID, body: MessageIn, request: Request,
               user: dict = Depends(get_current_user)):
    message_id = uuid.uuid4()
    async with request.app.state.db_pool.connection() as conn:
        cursor = await conn.execute(
            f"SELECT site_id FROM ({CONTACTS}) c WHERE c.id = %(other)s",
            {"me": user["id"], "other": other_id},
        )
        contact = await cursor.fetchone()
        if contact is None:
            raise HTTPException(status_code=403, detail="Akun ini tidak bisa dikirimi pesan")
        if body.inspection_id:
            cursor = await conn.execute(
                "SELECT 1 FROM inspections WHERE id = %s AND site_id = %s",
                (body.inspection_id, contact["site_id"]),
            )
            if await cursor.fetchone() is None:
                raise HTTPException(status_code=404, detail="Scan tidak ditemukan")
        await conn.execute(
            """INSERT INTO messages (id, site_id, sender_id, recipient_id, inspection_id, body)
            VALUES (%s, %s, %s, %s, %s, %s)""",
            (message_id, contact["site_id"], user["id"], other_id, body.inspection_id, body.body),
        )
    return {"id": message_id}


@router.post("/messages/{other_id}/read")
async def mark_read(other_id: uuid.UUID, request: Request, user: dict = Depends(get_current_user)):
    async with request.app.state.db_pool.connection() as conn:
        await conn.execute(
            """UPDATE messages SET read_at = statement_timestamp()
            WHERE sender_id = %s AND recipient_id = %s AND read_at IS NULL""",
            (other_id, user["id"]),
        )
    return {"status": "read"}
