"""CCTV gate: live, daftar rekaman, dan klip putar ulang.

Browser tidak pernah menghubungi server video langsung. Semua lewat sini supaya wajib login.
"""
import logging
import re
from datetime import datetime, timedelta
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import AwareDatetime
from starlette.background import BackgroundTask

from app.api.auth import get_current_user
from app.api.files import scan_site
from app.core.config import settings

logger = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/api/cameras", tags=["cameras"])

# Nama kamera sama dengan nama path di cctv/mediamtx.yml
Camera = Literal["rear", "left", "right", "top"]
CAMERAS = ("rear", "left", "right", "top")
LIVE_FILE = re.compile(r"[A-Za-z0-9_]+\.(m3u8|mp4)")
MAX_CLIP_SECONDS = 120

client = httpx.AsyncClient(timeout=httpx.Timeout(15, connect=3), trust_env=False)


def viewer(user: dict = Depends(get_current_user)) -> dict:
    """Hanya petugas dan supervisor yang boleh menonton CCTV."""
    scan_site(user)
    return user


async def ask(port: int, path: str, params: dict | None = None, stream: bool = False) -> httpx.Response:
    url = f"http://{settings.video_host}:{port}{path}"
    try:
        return await client.send(client.build_request("GET", url, params=params), stream=stream)
    except httpx.RequestError as exc:
        raise HTTPException(status_code=503, detail="Server video CCTV tidak dapat dihubungi") from exc


@router.get("")
async def list_cameras(_: dict = Depends(viewer)):
    try:
        response = await ask(9997, "/v3/paths/list")
        response.raise_for_status()
        online = {item["name"] for item in response.json()["items"] if item.get("online")}
    except (HTTPException, httpx.HTTPStatusError, KeyError, ValueError):
        return {"connected": False, "cameras": []}
    return {"connected": True, "cameras": [{"id": name, "online": name in online} for name in CAMERAS]}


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


@router.get("/{camera}/recordings")
async def recordings(camera: Camera, start: AwareDatetime, end: AwareDatetime,
                     _: dict = Depends(viewer)):
    response = await ask(9996, "/list", {"path": camera, "start": start.isoformat(),
                                         "end": end.isoformat()})
    if response.status_code == 404:
        return []
    if response.status_code != 200:
        logger.error("Daftar rekaman %s gagal: %s", camera, response.text[:200])
        raise HTTPException(status_code=502, detail="Daftar rekaman tidak dapat dibaca")
    return [{"start": datetime.fromisoformat(item["start"]), "duration": item["duration"]}
            for item in response.json()]


@router.get("/{camera}/clip")
async def clip(camera: Camera, start: AwareDatetime,
               duration: int = Query(default=60, ge=1, le=MAX_CLIP_SECONDS),
               _: dict = Depends(viewer)):
    # Pastikan rekamannya ada tepat di awal klip, supaya jam yang ditampilkan tidak meleset
    found = await recordings(camera, start, start + timedelta(seconds=duration), _)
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
