"""CCTV gate: live, daftar rekaman, dan klip putar ulang.

Browser tidak pernah menghubungi server video langsung. Semua lewat sini supaya wajib login.
"""
import asyncio
import logging
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import AwareDatetime
from starlette.background import BackgroundTask

from app.api.auth import get_current_user
from app.api.files import scan_site
from app.core.config import settings
from app.core.weather import camera_view, scale_for

logger = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/api/cameras", tags=["cameras"])

# Nama kamera sama dengan nama path di cctv/mediamtx.yml
Camera = Literal["rear", "left", "right", "top"]
CAMERAS = ("rear", "left", "right", "top")
LIVE_FILE = re.compile(r"[A-Za-z0-9_]+\.(m3u8|mp4)")
MAX_CLIP_SECONDS = 120

STATUS_SECONDS = 4
UNSTABLE_WINDOW = timedelta(minutes=10)  # pernah putus dalam rentang ini berarti belum stabil
DOWN_AFTER = timedelta(seconds=30)
status_lock = asyncio.Lock()
status_cache: dict = {}
last_videos: dict[str, tuple[float, datetime | None]] = {}

client = httpx.AsyncClient(timeout=httpx.Timeout(15, connect=3), trust_env=False)


def viewer(user: dict = Depends(get_current_user)) -> dict:
    """Hanya petugas dan supervisor yang boleh menonton CCTV."""
    scan_site(user)
    return user


def scanner_alive() -> bool:
    """Pemindai otomatis memperbarui file ini setiap beberapa detik selama berjalan."""
    try:
        return time.time() - (settings.scanner_dir / "hidup").stat().st_mtime < 30
    except OSError:
        return False


async def ask(port: int, path: str, params: dict | None = None, stream: bool = False) -> httpx.Response:
    url = f"http://{settings.video_host}:{port}{path}"
    try:
        return await client.send(client.build_request("GET", url, params=params), stream=stream)
    except httpx.RequestError as exc:
        raise HTTPException(status_code=503, detail="Server video CCTV tidak dapat dihubungi") from exc


async def video_api(path: str) -> dict:
    response = await ask(9997, path)
    response.raise_for_status()
    return {item["name"]: item for item in response.json()["items"]}


async def recorded(camera: str, since: timedelta) -> list[tuple[datetime, datetime]]:
    """Awal dan akhir setiap rekaman. Ada jeda di antaranya berarti videonya sempat putus."""
    now = datetime.now(timezone.utc)
    return [(item["start"], item["start"] + timedelta(seconds=item["duration"]))
            for item in await list_recordings(camera, now - since, now)]


async def last_video(camera: str) -> datetime | None:
    """Kapan kamera yang mati terakhir mengirim video. Diingat sebentar supaya rekaman tidak dibaca terus."""
    known = last_videos.get(camera)
    if known is None or time.monotonic() - known[0] > 60:
        spans = await recorded(camera, timedelta(hours=24))
        known = last_videos[camera] = (time.monotonic(), spans[-1][1] if spans else None)
    return known[1]


async def check_camera(name: str, path: dict, installed: bool) -> dict:
    """live, unstable (sempat putus), down (mati padahal terpasang), atau off (belum pernah dipasang)."""
    # Bukan "online": untuk kamera yang alamatnya diisi, nilainya selalu true walaupun kameranya mati
    if path.get("ready"):
        last_videos.pop(name, None)
        since = datetime.fromisoformat(path["readyTime"]) - timedelta(seconds=1)
        drops = sum(start < since for start, _ in await recorded(name, UNSTABLE_WINDOW))
        size = next((t["codecProps"] for t in path.get("tracks2") or []
                     if (t.get("codecProps") or {}).get("width")), {})
        return {"id": name, "online": True, "state": "unstable" if drops else "live", "drops": drops,
                "width": size.get("width"), "height": size.get("height"), "last_video": None}
    last = await last_video(name)
    if last and datetime.now(timezone.utc) - last < DOWN_AFTER:
        state = "unstable"  # mungkin hanya putus sebentar
    else:
        state = "down" if installed or last else "off"
    return {"id": name, "online": False, "state": state, "drops": 0,
            "width": None, "height": None, "last_video": last}


@router.get("")
async def list_cameras(request: Request, _: dict = Depends(viewer)):
    # Ditanya setiap layar yang terbuka, jadi satu hasil dipakai bersama selama beberapa detik
    async with status_lock:
        if not status_cache or time.monotonic() - status_cache["at"] > STATUS_SECONDS:
            try:
                paths, config = await asyncio.gather(
                    video_api("/v3/paths/list"), video_api("/v3/config/paths/list"))
                # Alamat kamera berisi password: hanya dicek ada atau tidak, jangan dikirim ke browser
                cameras = await asyncio.gather(*(
                    check_camera(name, paths.get(name, {}),
                                 config.get(name, {}).get("source", "publisher") != "publisher")
                    for name in CAMERAS))
                for camera in cameras:
                    view = await camera_view(request.app.state.db_pool, camera["id"])
                    camera["conditions"] = view["conditions"]
                    # Hanya kalau kalibrasinya berlaku untuk gambar yang sekarang
                    camera["scene_width_cm"] = scale_for(view, camera["width"], camera["height"])
                result = {"connected": True, "cameras": cameras, "scanning": scanner_alive()}
            except (HTTPException, httpx.HTTPStatusError, KeyError, ValueError):
                result = {"connected": False, "cameras": [], "scanning": False}
            status_cache.update(at=time.monotonic(), result=result)
        return status_cache["result"]


@router.get("/{camera}/live/{name}")
async def live(camera: Camera, name: str, request: Request, _: dict = Depends(viewer)):
    if not LIVE_FILE.fullmatch(name):
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    params = {}
    if "session" in request.query_params:
        params["session"] = request.query_params["session"]
    if name == "index.m3u8":
        params["cookieCheck"] = "1"  # server video memberi sesi lewat alamat, bukan cookie
    response = await ask(8888, f"/{camera}/{name}", params)
    if response.status_code != 200:
        raise HTTPException(status_code=404, detail="Kamera sedang tidak mengirim gambar")
    return Response(response.content, media_type=response.headers.get("content-type"),
                    headers={"Cache-Control": "no-store"})


async def list_recordings(camera: str, start: datetime, end: datetime) -> list[dict]:
    response = await ask(9996, "/list", {"path": camera, "start": start.isoformat(),
                                         "end": end.isoformat()})
    if response.status_code == 404:
        return []
    if response.status_code != 200:
        logger.error("Daftar rekaman %s gagal: %s", camera, response.text[:200])
        raise HTTPException(status_code=502, detail="Daftar rekaman tidak dapat dibaca")
    return [{"start": datetime.fromisoformat(item["start"]), "duration": item["duration"]}
            for item in response.json()]


@router.get("/{camera}/recordings")
async def recordings(camera: Camera, start: AwareDatetime, end: AwareDatetime,
                     _: dict = Depends(viewer)):
    return await list_recordings(camera, start, end)


@router.get("/{camera}/clip")
async def clip(camera: Camera, start: AwareDatetime,
               duration: int = Query(default=60, ge=1, le=MAX_CLIP_SECONDS),
               _: dict = Depends(viewer)):
    # Pastikan rekamannya ada tepat di awal klip, supaya jam yang ditampilkan tidak meleset
    found = await list_recordings(camera, start, start + timedelta(seconds=duration))
    if not found or found[0]["start"] - start > timedelta(seconds=1):
        raise HTTPException(status_code=404, detail="Tidak ada rekaman pada waktu itu")
    response = await ask(9996, "/get", {"path": camera, "start": start.isoformat(),
                                        "duration": duration, "format": "mp4"}, stream=True)
    if response.status_code != 200:
        await response.aclose()
        raise HTTPException(status_code=404, detail="Tidak ada rekaman pada waktu itu")
    return StreamingResponse(response.aiter_bytes(), media_type="video/mp4",
                             headers={"Cache-Control": "no-store"},
                             background=BackgroundTask(response.aclose))
