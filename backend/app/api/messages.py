"""Pesan petugas dan supervisor, serta pemberitahuan data baru untuk layar yang sedang terbuka."""
import hashlib
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, ValidationError, field_validator
from starlette.concurrency import run_in_threadpool

from app.api.auth import get_current_user
from app.api.files import write_file
from app.core.config import settings
from app.core.uploads import MAX_BYTES, BadFile, read_attachment

router = APIRouter(prefix="/api", tags=["messages"])

PER_MINUTE = 30  # pesan per orang

# Lawan bicara: akun aktif di lokasi yang sama, dan salah satunya supervisor
CONTACTS = """SELECT DISTINCT ON (u.id) u.id, u.display_name, theirs.role_code, mine.site_id
    FROM access_grants mine
    JOIN access_grants theirs ON theirs.site_id = mine.site_id AND theirs.user_id <> mine.user_id
    JOIN sites t ON t.id = mine.site_id AND t.enabled
    JOIN users u ON u.id = theirs.user_id AND u.status = 'ACTIVE'
    -- Akun tanpa password (pemindai CCTV) tidak bisa membaca pesan
    JOIN local_credentials k ON k.user_id = u.id
    WHERE mine.user_id = %(me)s
      AND mine.role_code IN ('SUPERVISOR', 'OPERATOR')
      AND theirs.role_code IN ('SUPERVISOR', 'OPERATOR')
      AND 'SUPERVISOR' IN (mine.role_code, theirs.role_code)
    ORDER BY u.id, theirs.role_code DESC"""


class MessageIn(BaseModel):
    body: str = Field(max_length=2000)
    inspection_id: uuid.UUID | None = None
    reply_to_id: uuid.UUID | None = None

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
            """SELECT string_agg(id::text, '/' ORDER BY id) AS rates
            FROM rate_versions WHERE site_id = ANY(%s) AND status = 'ACTIVE'""",
            (sites,),
        )
        rates = (await cursor.fetchone())["rates"]
        cursor = await conn.execute(
            """SELECT concat_ws('/', count(*), count(read_at), count(deleted_at)) AS messages,
                count(*) FILTER (WHERE recipient_id = %(me)s AND read_at IS NULL
                    AND deleted_at IS NULL) AS unread
            FROM messages WHERE %(me)s IN (sender_id, recipient_id)""",
            {"me": user["id"]},
        )
        counts = await cursor.fetchone()
        cursor = await conn.execute(
            """SELECT m.id, m.sender_id, u.display_name AS sender_name, left(m.body, 140) AS body, m.created_at
            FROM messages m JOIN users u ON u.id = m.sender_id
            WHERE m.recipient_id = %s AND m.read_at IS NULL AND m.deleted_at IS NULL
            ORDER BY m.created_at DESC, m.id DESC LIMIT 1""",
            (user["id"],),
        )
        latest = await cursor.fetchone()
        cursor = await conn.execute(
            "SELECT count(*) AS n FROM alert_reads WHERE user_id = %s", (user["id"],))
        return {"scans": scans, "rates": rates, **counts, "latest": latest,
                "read_alerts": (await cursor.fetchone())["n"]}


@router.get("/messages")
async def contacts(request: Request, user: dict = Depends(get_current_user)):
    async with request.app.state.db_pool.connection() as conn:
        cursor = await conn.execute(
            f"""SELECT c.id, c.display_name, c.role_code, last.body AS last_body,
                last.created_at AS last_at, last.sender_id = %(me)s AS last_mine,
                last.read_at IS NOT NULL AS last_read, last.media_type AS last_file,
                last.deleted AS last_deleted,
                (SELECT count(*) FROM messages m WHERE m.sender_id = c.id
                    AND m.recipient_id = %(me)s AND m.read_at IS NULL AND m.deleted_at IS NULL) AS unread
            FROM ({CONTACTS}) c
            LEFT JOIN LATERAL (
                SELECT CASE WHEN m.deleted_at IS NULL THEN left(m.body, 140) END AS body, m.created_at,
                    m.sender_id, m.read_at, a.media_type, m.deleted_at IS NOT NULL AS deleted
                FROM messages m
                LEFT JOIN message_attachments a ON a.message_id = m.id AND m.deleted_at IS NULL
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
    """200 pesan terakhir, dari yang paling lama. Isi pesan yang sudah dihapus tidak ikut dikirim."""
    async with request.app.state.db_pool.connection() as conn:
        cursor = await conn.execute(
            """SELECT * FROM (
                SELECT m.id, m.sender_id <> %(other)s AS mine, m.created_at, m.read_at,
                    m.deleted_at IS NOT NULL AS deleted,
                    CASE WHEN m.deleted_at IS NULL THEN m.body ELSE '' END AS body,
                    i.id AS inspection_id, i.container_number,
                    CASE WHEN a.id IS NOT NULL THEN json_build_object('id', a.id, 'name', a.file_name,
                        'media_type', a.media_type, 'size', a.byte_size, 'width', a.width_px,
                        'height', a.height_px, 'has_caption', a.has_caption) END AS attachment,
                    CASE WHEN r.id IS NOT NULL THEN json_build_object('id', r.id,
                        'mine', r.sender_id <> %(other)s, 'deleted', r.deleted_at IS NOT NULL,
                        'body', CASE WHEN r.deleted_at IS NULL THEN left(r.body, 140) ELSE '' END,
                        'media_type', ra.media_type) END AS reply_to
                FROM messages m LEFT JOIN inspections i ON i.id = m.inspection_id AND m.deleted_at IS NULL
                LEFT JOIN message_attachments a ON a.message_id = m.id AND m.deleted_at IS NULL
                LEFT JOIN messages r ON r.id = m.reply_to_id AND m.deleted_at IS NULL
                LEFT JOIN message_attachments ra ON ra.message_id = r.id AND r.deleted_at IS NULL
                WHERE (m.sender_id = %(other)s AND m.recipient_id = %(me)s)
                   OR (m.sender_id = %(me)s AND m.recipient_id = %(other)s)
                ORDER BY m.created_at DESC, m.id DESC LIMIT 200
            ) recent ORDER BY created_at, id""",
            {"me": user["id"], "other": other_id},
        )
        return await cursor.fetchall()


async def check_recipient(conn, user: dict, other_id: uuid.UUID, inspection_id: uuid.UUID | None,
                          reply_to_id: uuid.UUID | None) -> uuid.UUID:
    """Pastikan boleh mengirim ke orang ini. Hasilnya lokasi yang dipakai bersama."""
    cursor = await conn.execute(
        f"SELECT site_id FROM ({CONTACTS}) c WHERE c.id = %(other)s",
        {"me": user["id"], "other": other_id},
    )
    contact = await cursor.fetchone()
    if contact is None:
        raise HTTPException(status_code=403, detail="Akun ini tidak bisa dikirimi pesan")
    if inspection_id:
        cursor = await conn.execute(
            "SELECT 1 FROM inspections WHERE id = %s AND site_id = %s",
            (inspection_id, contact["site_id"]),
        )
        if await cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail="Scan tidak ditemukan")
    if reply_to_id:
        # Hanya pesan di percakapan ini, supaya isi percakapan orang lain tidak bisa dikutip
        cursor = await conn.execute(
            """SELECT 1 FROM messages WHERE id = %(id)s AND deleted_at IS NULL
                AND ((sender_id = %(me)s AND recipient_id = %(other)s)
                  OR (sender_id = %(other)s AND recipient_id = %(me)s))""",
            {"id": reply_to_id, "me": user["id"], "other": other_id},
        )
        if await cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail="Pesan yang dibalas tidak ditemukan")
    cursor = await conn.execute(
        """SELECT count(*) AS n FROM messages
        WHERE sender_id = %s AND created_at > statement_timestamp() - interval '1 minute'""",
        (user["id"],),
    )
    if (await cursor.fetchone())["n"] >= PER_MINUTE:
        raise HTTPException(status_code=429, detail="Terlalu banyak pesan. Tunggu sebentar.")
    return contact["site_id"]


async def insert_message(conn, user: dict, other_id: uuid.UUID, site_id: uuid.UUID, body: MessageIn) -> uuid.UUID:
    message_id = uuid.uuid4()
    await conn.execute(
        """INSERT INTO messages (id, site_id, sender_id, recipient_id, inspection_id, reply_to_id, body)
        VALUES (%s, %s, %s, %s, %s, %s, %s)""",
        (message_id, site_id, user["id"], other_id, body.inspection_id, body.reply_to_id, body.body),
    )
    return message_id


@router.post("/messages/{other_id}", status_code=201)
async def send(other_id: uuid.UUID, body: MessageIn, request: Request,
               user: dict = Depends(get_current_user)):
    async with request.app.state.db_pool.connection() as conn:
        site_id = await check_recipient(conn, user, other_id, body.inspection_id, body.reply_to_id)
        return {"id": await insert_message(conn, user, other_id, site_id, body)}


@router.post("/messages/{other_id}/files", status_code=201)
async def send_file(other_id: uuid.UUID, request: Request, file: UploadFile = File(...),
                    caption: str = Form(default="", max_length=2000),
                    inspection_id: uuid.UUID | None = Form(default=None),
                    reply_to_id: uuid.UUID | None = Form(default=None),
                    user: dict = Depends(get_current_user)):
    pool = request.app.state.db_pool
    # Izin diperiksa dulu, supaya file dari orang yang tidak berhak tidak diolah sama sekali
    async with pool.connection() as conn:
        site_id = await check_recipient(conn, user, other_id, inspection_id, reply_to_id)

    data = await file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Ukuran file maksimal 15 MB")
    try:
        found = await run_in_threadpool(read_attachment, data, file.filename)
        has_caption = bool(caption.replace("\x00", "").strip())
        body = MessageIn(body=caption if has_caption else found["name"],
                         inspection_id=inspection_id, reply_to_id=reply_to_id)
    except BadFile as exc:
        raise HTTPException(status_code=415, detail=str(exc)) from exc
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail="Keterangan tidak valid") from exc

    attachment_id = uuid.uuid4()
    key = f"messages/{site_id}/{attachment_id}"
    await run_in_threadpool(write_file, key, found["data"])
    try:
        async with pool.connection() as conn:
            message_id = await insert_message(conn, user, other_id, site_id, body)
            await conn.execute(
                """INSERT INTO message_attachments (id, message_id, object_key, file_name, media_type,
                    byte_size, sha256, width_px, height_px, has_caption)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                (attachment_id, message_id, key, found["name"], found["media_type"],
                 len(found["data"]), hashlib.sha256(found["data"]).digest(),
                 found["width"], found["height"], has_caption),
            )
    except BaseException:
        (settings.file_dir / key).unlink(missing_ok=True)
        raise
    return {"id": message_id}


@router.get("/messages/files/{attachment_id}")
async def open_file(attachment_id: uuid.UUID, request: Request, user: dict = Depends(get_current_user)):
    """Hanya pengirim dan penerima yang bisa membuka lampiran."""
    async with request.app.state.db_pool.connection() as conn:
        cursor = await conn.execute(
            """SELECT a.object_key, a.file_name, a.media_type, a.width_px IS NOT NULL AS image
            FROM message_attachments a JOIN messages m ON m.id = a.message_id
            WHERE a.id = %(id)s AND m.deleted_at IS NULL
                AND %(me)s IN (m.sender_id, m.recipient_id)""",
            {"id": attachment_id, "me": user["id"]},
        )
        found = await cursor.fetchone()
    if found is None:
        raise HTTPException(status_code=404, detail="File tidak ditemukan")
    # Dokumen selalu diunduh, tidak pernah dibuka sebagai halaman di alamat aplikasi ini
    return FileResponse(
        settings.file_dir / found["object_key"], media_type=found["media_type"], filename=found["file_name"],
        content_disposition_type="inline" if found["image"] else "attachment",
        headers={"Cache-Control": "private, max-age=3600" if found["image"] else "no-store",
                 "Content-Security-Policy": "default-src 'none'; sandbox",
                 "X-Content-Type-Options": "nosniff"},
    )


@router.delete("/messages/{message_id}")
async def delete_message(message_id: uuid.UUID, request: Request, user: dict = Depends(get_current_user)):
    """Hapus pesan sendiri untuk kedua pihak. Barisnya tetap ada di database sebagai bukti."""
    async with request.app.state.db_pool.connection() as conn:
        cursor = await conn.execute(
            """UPDATE messages SET deleted_at = coalesce(deleted_at, statement_timestamp())
            WHERE id = %s AND sender_id = %s""",
            (message_id, user["id"]),
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Pesan tidak ditemukan")
    return {"status": "deleted"}


@router.post("/messages/{other_id}/read")
async def mark_read(other_id: uuid.UUID, request: Request, user: dict = Depends(get_current_user)):
    async with request.app.state.db_pool.connection() as conn:
        await conn.execute(
            """UPDATE messages SET read_at = statement_timestamp()
            WHERE sender_id = %s AND recipient_id = %s AND read_at IS NULL""",
            (other_id, user["id"]),
        )
    return {"status": "read"}
