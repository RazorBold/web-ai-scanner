"""Setelan kamera untuk admin: alamat RTSP, kondisi cuaca, dan kalibrasi ukuran.

Alamat kamera berisi password. Alamat itu hanya disimpan di database dan server video,
tidak pernah dikirim lagi ke browser dan tidak ditulis ke log.
"""
import asyncio
import logging
import math
import os
import re
from typing import Literal
from urllib.parse import parse_qsl, quote, urlsplit

import httpx
import psycopg
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from psycopg.types.json import Jsonb
from psycopg_pool import PoolTimeout
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from app.api.accounts import get_admin
from app.api.cameras import CAMERAS, check_camera, client, status_cache, video_api
from app.core.config import settings
from app.core.weather import Conditions, prepare, scale_for

logger = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/api/camera-settings", tags=["camera-settings"])

CameraId = Literal["rear", "left", "right", "top", "entry_rear", "entry_left", "entry_right", "entry_top"]
ALL_CAMERAS = (*CAMERAS, *(f"entry_{name}" for name in CAMERAS))
SYNC_SECONDS = 15


class Strict(BaseModel):
    # Isi kiriman tidak diulang di pesan galat, karena bisa berisi password kamera
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)


class AddressIn(Strict):
    """Username dan password boleh dipisah, supaya tanda seperti @ atau / di password tidak merusak alamat."""
    address: str | None = Field(max_length=500)
    username: str = Field(default="", max_length=100)
    password: str = Field(default="", max_length=200)


class ConditionsIn(Strict):
    conditions: Conditions


class Point(Strict):
    x: float = Field(ge=0, le=100)
    y: float = Field(ge=0, le=100)


class CalibrationIn(Strict):
    """Garis di gambar yang panjang aslinya diketahui. Titiknya dalam persen dari ukuran gambar."""
    start: Point
    end: Point
    length_cm: float = Field(ge=5, le=2000)
    width: int = Field(ge=100, le=20000)
    height: int = Field(ge=100, le=20000)


# Pilihan di belakang alamat yang pasti bukan rahasia. Yang lain disembunyikan
OPEN_OPTIONS = {"channel", "subtype", "stream", "streamtype", "unicast", "profile", "proto", "transportmode"}


def shown_address(url: str | None) -> str | None:
    """Alamat tanpa username dan password. Sebagian merek menaruh password di path atau di pilihannya."""
    if not url:
        return None
    parts = urlsplit(url)
    path = "/…" if re.search(r"pass|pwd|user|token|key|auth", parts.path, re.IGNORECASE) else parts.path
    options = {name.lower() for name, _ in parse_qsl(parts.query, keep_blank_values=True)}
    query = f"?{parts.query if options and options <= OPEN_OPTIONS else '…'}" if parts.query else ""
    return f"{parts.scheme}://{parts.netloc.rpartition('@')[2]}{path}{query}"


def same_view(a: str | None, b: str | None) -> bool:
    """Kamera yang sama walaupun username atau passwordnya diganti."""
    view = lambda url: url and (urlsplit(url)._replace(netloc=urlsplit(url).netloc.rpartition("@")[2]))
    return view(a) == view(b)


def build_address(body: AddressIn) -> str:
    url = (body.address or "").strip()
    try:
        parts = urlsplit(url)
        ok = (parts.scheme in ("rtsp", "rtsps") and parts.hostname and (parts.port or 1) > 0
              and re.fullmatch(r"[\x21-\x7e]+", url) and "#" not in url
              # @ di belakang berarti password di alamatnya memuat tanda / atau ?
              and "@" not in parts.path + parts.query)
    except ValueError:
        ok = False
    if not ok or (body.password and not body.username):
        raise HTTPException(status_code=422, detail="Alamat kamera harus berbentuk rtsp://...")
    if body.username:
        login = quote(body.username, safe="") + (f":{quote(body.password, safe='')}" if body.password else "")
        url = parts._replace(netloc=f"{login}@{parts.netloc.rpartition('@')[2]}").geturl()
    if len(url) > 500:
        raise HTTPException(status_code=422, detail="Alamat kamera terlalu panjang")
    return url


async def set_source(camera: str, source: str) -> None:
    """Ganti alamat di server video. Berlaku langsung, tanpa menyalakan ulang apa pun."""
    try:
        response = await client.patch(
            f"http://{settings.video_host}:9997/v3/config/paths/patch/{camera}", json={"source": source})
    except httpx.RequestError as exc:
        raise HTTPException(status_code=503, detail="Server video CCTV tidak dapat dihubungi") from exc
    if response.status_code == 400:
        raise HTTPException(status_code=422, detail="Alamat kamera ditolak server video")
    if response.status_code != 200:
        raise HTTPException(status_code=502, detail="Server video gagal menyimpan alamat")


async def read_rows(pool) -> dict[str, dict]:
    async with pool.connection() as conn:
        cursor = await conn.execute(
            """SELECT id, source_url, conditions, scene_width_cm::float8 AS scene_width_cm,
                calibrated_width, calibrated_height, calibrated_at FROM camera_settings""")
        return {row["id"]: row for row in await cursor.fetchall()}


address_lock = asyncio.Lock()  # supaya alamat yang sedang diganti tidak dikembalikan ke yang lama


async def keep_addresses(pool) -> None:
    """Server video lupa alamatnya setiap dinyalakan ulang, jadi dicocokkan terus dengan database."""
    while True:
        try:
            async with address_lock:
                rows = await read_rows(pool)
                if any(row["source_url"] for row in rows.values()):
                    config = await video_api("/v3/config/paths/list")
                    for camera, row in rows.items():
                        # Server video menyamarkan password di jawabannya, jadi yang dibandingkan sisanya
                        if row["source_url"] and not same_view(config[camera]["source"], row["source_url"]):
                            await set_source(camera, row["source_url"])
                            logger.info("Alamat kamera %s dipasang lagi di server video", camera)
        except (psycopg.Error, PoolTimeout, HTTPException, httpx.HTTPStatusError, KeyError, ValueError) as exc:
            # Hanya jenisnya: pesannya bisa memuat alamat kamera
            logger.warning("Alamat kamera belum bisa dicocokkan: %s", type(exc).__name__)
        await asyncio.sleep(SYNC_SECONDS)


async def describe(pool) -> dict:
    rows = await read_rows(pool)
    try:
        paths, config = await asyncio.gather(video_api("/v3/paths/list"), video_api("/v3/config/paths/list"))
        states = await asyncio.gather(*(
            check_camera(name, paths.get(name, {}), config.get(name, {}).get("source", "publisher") != "publisher")
            for name in ALL_CAMERAS))
        connected = True
    except (HTTPException, httpx.HTTPStatusError, KeyError, ValueError):
        paths, config, states, connected = {}, {}, [None] * len(ALL_CAMERAS), False
    cameras = []
    for name, state in zip(ALL_CAMERAS, states):
        row = rows.get(name)
        state = state or {}
        width, height = state.get("width"), state.get("height")
        source = config.get(name, {}).get("source", "publisher")
        own = bool(row and row["source_url"])
        codec = next((t.get("codec") for t in paths.get(name, {}).get("tracks2") or []
                      if (t.get("codecProps") or {}).get("width")), None)
        cameras.append({
            "id": name, "state": state.get("state"), "last_video": state.get("last_video"),
            "width": width, "height": height, "codec": codec,
            "address": shown_address(row["source_url"] if own else source if source != "publisher" else None),
            # Alamat yang diisi langsung di server video tidak bisa dihapus dari sini
            "set_here": own,
            "conditions": row["conditions"] if row else "DAYLIGHT",
            "calibration": "none" if not row or not row["scene_width_cm"]
            else "ok" if not width or scale_for(row, width, height) else "outdated",
            "scene_width_cm": row["scene_width_cm"] if row else None,
            "calibrated_at": row["calibrated_at"] if row else None,
        })
    return {"connected": connected, "cameras": cameras}


async def save(request: Request, user: dict, camera: str, event: str, changes: dict, values: dict) -> dict:
    """Simpan sebagian setelan satu kamera dan catat siapa yang mengubahnya."""
    pool = request.app.state.db_pool
    site_id = next(g["site_id"] for g in user["grants"] if g["role_code"] == "ADMIN")
    names = list(values)  # nama kolom dari kode ini sendiri, bukan dari pengguna
    async with pool.connection() as conn:
        await conn.execute(
            f"""INSERT INTO camera_settings (id, updated_by, {', '.join(names)})
            VALUES (%(id)s, %(actor)s, {', '.join(f'%({n})s' for n in names)})
            ON CONFLICT (id) DO UPDATE SET updated_by = EXCLUDED.updated_by, updated_at = statement_timestamp(),
                {', '.join(f'{n} = EXCLUDED.{n}' for n in names)}""",
            {"id": camera, "actor": user["id"], **values})
        await conn.execute(
            """INSERT INTO audit_events (id, actor_user_id, site_id, resource_type, event_type, request_id, changes)
            VALUES (gen_random_uuid(), %s, %s, 'camera', %s, gen_random_uuid(), %s)""",
            (user["id"], site_id, event, Jsonb({"camera": camera, **changes})))
    status_cache.clear()
    return await describe(pool)


NOT_CALIBRATED = dict.fromkeys(("scene_width_cm", "calibrated_width", "calibrated_height", "calibrated_at"))


@router.get("")
async def list_settings(request: Request, _: dict = Depends(get_admin)):
    return await describe(request.app.state.db_pool)


@router.post("/{camera}/address")
async def set_address(camera: CameraId, body: AddressIn, request: Request, user: dict = Depends(get_admin)):
    address = build_address(body) if body.address else None
    async with address_lock:
        row = (await read_rows(request.app.state.db_pool)).get(camera)
        old = row["source_url"] if row else None
        if address is None and old is None:
            raise HTTPException(status_code=409, detail="Kamera ini belum punya alamat yang diisi dari sini")
        await set_source(camera, address or "publisher")
        values: dict = {"source_url": address}
        # Kamera lain berarti sudut dan jaraknya lain. Hanya ganti password: kalibrasinya tetap
        if not same_view(address, old):
            values |= NOT_CALIBRATED
        return await save(request, user, camera, "CAMERA_ADDRESS_SET" if address else "CAMERA_ADDRESS_REMOVED",
                          {"address": shown_address(address)}, values)


@router.post("/{camera}/conditions")
async def set_conditions(camera: CameraId, body: ConditionsIn, request: Request, user: dict = Depends(get_admin)):
    return await save(request, user, camera, "CAMERA_CONDITIONS_SET", body.model_dump(), body.model_dump())


@router.post("/{camera}/calibration")
async def set_calibration(camera: CameraId, body: CalibrationIn, request: Request, user: dict = Depends(get_admin)):
    # Panjang garis dibanding lebar gambar
    part = math.hypot(body.end.x - body.start.x, (body.end.y - body.start.y) * body.height / body.width) / 100
    if part < 0.1:
        raise HTTPException(status_code=422, detail="Garisnya terlalu pendek untuk diukur")
    scene = round(body.length_cm / part, 1)
    if not 20 <= scene <= 5000:
        raise HTTPException(status_code=422, detail="Ukurannya tidak masuk akal")
    return await save(request, user, camera, "CAMERA_CALIBRATED", {"scene_width_cm": scene},
                      {"scene_width_cm": scene, "calibrated_width": body.width, "calibrated_height": body.height,
                       "calibrated_at": "now"})


@router.delete("/{camera}/calibration")
async def clear_calibration(camera: CameraId, request: Request, user: dict = Depends(get_admin)):
    return await save(request, user, camera, "CAMERA_CALIBRATION_REMOVED", {}, dict(NOT_CALIBRATED))


picture_slots = asyncio.Semaphore(2)  # paling banyak dua sekaligus, supaya server tidak terbebani


def grab(camera: str) -> bytes | None:
    # Diimpor di sini karena pilihan transport harus diisi sebelum cv2 membuka video
    os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp")
    import cv2
    video = cv2.VideoCapture(f"rtsp://{settings.video_host}:8554/{camera}", cv2.CAP_FFMPEG,
                             [cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, 8000, cv2.CAP_PROP_READ_TIMEOUT_MSEC, 8000])
    try:
        ok, image = video.read()
        ok, jpg = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 92]) if ok else (False, None)
        return jpg.tobytes() if ok else None
    finally:
        video.release()


@router.get("/{camera}/picture")
async def picture(camera: CameraId, conditions: Conditions = "DAYLIGHT", _: dict = Depends(get_admin)):
    """Satu gambar terbaru, seperti yang akan dilihat AI pada kondisi itu."""
    paths = await video_api("/v3/paths/list")
    if not paths.get(camera, {}).get("ready"):
        raise HTTPException(status_code=404, detail="Kamera sedang tidak mengirim gambar")
    async with picture_slots:
        image = await run_in_threadpool(grab, camera)
    if image is None:
        raise HTTPException(status_code=404, detail="Kamera sedang tidak mengirim gambar")
    return Response(await run_in_threadpool(prepare, image, conditions), media_type="image/jpeg",
                    headers={"Cache-Control": "no-store"})
