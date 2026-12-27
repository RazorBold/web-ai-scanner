import hashlib
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from PIL import ExifTags
from starlette.concurrency import run_in_threadpool

from app.api.auth import get_current_user
from app.core.config import settings
from app.core.uploads import IMAGE_TYPES, MAX_BYTES, check_image

router = APIRouter(prefix="/api/files", tags=["files"])


def scan_site(user: dict) -> uuid.UUID:
    for grant in user["grants"]:
        if grant["role_code"] in ("SUPERVISOR", "OPERATOR"):
            return grant["site_id"]
    raise HTTPException(status_code=403, detail="Akun ini tidak boleh melakukan scan")


def read_image(data: bytes) -> tuple[str, int, int]:
    try:
        image, kind = check_image(data)
        size = image.size
        image.verify()
        # Foto HP bisa disimpan miring; browser dan model melihatnya setelah ditegakkan.
        # Dibuka lagi, karena gambar yang sudah lewat verify() tidak bisa dibaca
        if check_image(data)[0].getexif().get(ExifTags.Base.Orientation, 1) in (5, 6, 7, 8):
            size = size[::-1]
        return IMAGE_TYPES[kind], *size
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Gambar tidak valid") from exc


def write_file(key: str, data: bytes) -> None:
    path = settings.file_dir / key
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


@router.post("", status_code=201)
async def upload(request: Request, file: UploadFile = File(...),
                 user: dict = Depends(get_current_user)):
    site_id = scan_site(user)
    data = await file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Ukuran gambar maksimal 15 MB")
    return await store_photo(request.app.state.db_pool, site_id, data)


async def store_photo(pool, site_id: uuid.UUID, data: bytes) -> dict:
    media_type, width, height = await run_in_threadpool(read_image, data)
    asset_id = uuid.uuid4()
    key = f"{site_id}/{asset_id}"
    async with pool.connection() as conn:
        await conn.execute(
            """INSERT INTO file_assets (id, site_id, object_key, reservation_token)
            VALUES (%s, %s, %s, %s)""",
            (asset_id, site_id, key, uuid.uuid4()),
        )
    await run_in_threadpool(write_file, key, data)
    async with pool.connection() as conn:
        await conn.execute(
            """UPDATE file_assets SET state = 'READY', sha256 = %s, media_type = %s,
                byte_size = %s, width_px = %s, height_px = %s, ready_at = statement_timestamp()
            WHERE id = %s""",
            (hashlib.sha256(data).digest(), media_type, len(data), width, height, asset_id),
        )
    return {"id": asset_id, "width": width, "height": height}


@router.get("/{asset_id}")
async def download(asset_id: uuid.UUID, request: Request,
                   user: dict = Depends(get_current_user)):
    sites = [grant["site_id"] for grant in user["grants"]]
    async with request.app.state.db_pool.connection() as conn:
        cursor = await conn.execute(
            """SELECT object_key, media_type FROM file_assets
            WHERE id = %s AND site_id = ANY(%s) AND state = 'READY'""",
            (asset_id, sites),
        )
        asset = await cursor.fetchone()
    if asset is None:
        raise HTTPException(status_code=404, detail="Foto tidak ditemukan")
    return FileResponse(settings.file_dir / asset["object_key"], media_type=asset["media_type"],
                        headers={"Cache-Control": "private, max-age=3600",
                                 "X-Content-Type-Options": "nosniff"})
