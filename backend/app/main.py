import asyncio
import logging
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import Depends, FastAPI, UploadFile, File, Form, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
import httpx
import psycopg

from app.api.accounts import router as accounts_router
from app.api.alerts import router as alerts_router
from app.api.auth import get_current_user, router as auth_router
from app.api.camera_settings import keep_addresses, router as camera_settings_router
from app.api.cameras import Camera, client as video_client, router as cameras_router
from app.api.files import read_image, router as files_router, scan_site
from app.api.inspections import router as inspections_router
from app.api.messages import router as messages_router
from app.api.rates import router as rates_router
from app.api.reviews import router as reviews_router
from app.core.config import settings
from app.core.database import check_database, create_pool
from app.core.limits import LimitBody
from app.core.uploads import MAX_BYTES
from app.core.weather import camera_view, prepare

logger = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(app: FastAPI):
    pool = create_pool()
    await pool.open(wait=False)
    app.state.db_pool = pool
    addresses = asyncio.create_task(keep_addresses(pool))
    try:
        yield
    finally:
        addresses.cancel()
        await pool.close()
        await video_client.aclose()


app = FastAPI(
    title="Web AI Scanner Backend",
    description="Backend API untuk Web AI Scanner",
    version="1.0.0",
    lifespan=lifespan,
    # Daftar alamat API tidak perlu bisa dibaca orang luar
    docs_url=None, redoc_url=None, openapi_url=None,
)

app.add_middleware(LimitBody)


@app.exception_handler(RequestValidationError)
async def invalid_request(_: Request, exc: RequestValidationError):
    """Bawaan FastAPI mengulang isi kiriman di pesan galat, padahal isinya bisa berupa password."""
    errors = [{key: error[key] for key in ("type", "loc", "msg")} for error in exc.errors()]
    return JSONResponse(jsonable_encoder({"detail": errors}), status_code=422)


app.include_router(auth_router)
app.include_router(files_router)
app.include_router(inspections_router)
app.include_router(reviews_router)
app.include_router(rates_router)
app.include_router(messages_router)
app.include_router(alerts_router)
app.include_router(cameras_router)
app.include_router(accounts_router)
app.include_router(camera_settings_router)

OCR_API_URL = settings.ocr_api_url
DAMAGE_API_URL = settings.damage_api_url


@app.get("/")
async def root():
    return {
        "service": "Web AI Scanner Backend",
        "status": "running",
    }


@app.get("/health")
async def health():
    return {
        "status": "healthy",
        "service": "web-ai-scanner-backend",
    }


@app.get("/health/db")
async def health_db(request: Request):
    try:
        result = await check_database(request.app.state.db_pool)
    except psycopg.Error:
        logger.exception("Pemeriksaan database gagal")
        raise HTTPException(
            status_code=503,
            detail="Database tidak dapat dihubungi",
        )

    return {"status": "healthy", **result}


async def forward_image(
    upload: UploadFile,
    target_url: str,
    service_name: str,
    conditions: str = "DAYLIGHT",
    data: dict | None = None,
):
    image_bytes = await upload.read(MAX_BYTES + 1)
    if len(image_bytes) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Ukuran gambar maksimal 15 MB")
    # Hanya gambar yang benar-benar valid yang diteruskan ke model
    media_type, _, _ = await run_in_threadpool(read_image, image_bytes)
    if conditions != "DAYLIGHT":
        image_bytes, media_type = await run_in_threadpool(prepare, image_bytes, conditions), "image/jpeg"

    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            response = await client.post(
                target_url,
                files={
                    "file": (
                        "image.jpg",
                        image_bytes,
                        media_type,
                    )
                },
                data=data,
            )

        if response.status_code >= 400:
            raise HTTPException(
                status_code=502,
                detail=f"{service_name} gagal memproses gambar",
            )

        return response.json()

    except httpx.RequestError:
        raise HTTPException(
            status_code=502,
            detail=f"Tidak dapat menghubungi {service_name}",
        )

    except ValueError:
        raise HTTPException(
            status_code=502,
            detail=f"Respons {service_name} bukan JSON yang valid",
        )


def may_scan(user: dict = Depends(get_current_user)) -> None:
    """AI hanya untuk akun yang boleh melakukan scan."""
    scan_site(user)


async def camera_conditions(request: Request, camera: Camera | None = Form(default=None)) -> str:
    """Kondisi cuaca kamera yang mengambil gambarnya. Foto unggahan tidak menyebut kamera, jadi tidak diolah."""
    return "DAYLIGHT" if camera is None else (await camera_view(request.app.state.db_pool, camera))["conditions"]


@app.post("/api/ai/scan", dependencies=[Depends(may_scan)])
async def scan_ocr(file: UploadFile = File(...), conditions: str = Depends(camera_conditions)):
    return await forward_image(
        upload=file,
        target_url=f"{OCR_API_URL}/scan",
        service_name="End-Rear-OCR",
        conditions=conditions,
    )


@app.post("/api/ai/detect", dependencies=[Depends(may_scan)])
async def detect_damage(
    file: UploadFile = File(...),
    side: Literal["LEFT", "RIGHT", "TOP", "REAR"] = Form("LEFT"),
    corners: str = Form("", max_length=300),  # sudut yang ditandai petugas, dalam piksel; diperiksa Damage-OCR
    conditions: str = Depends(camera_conditions),
):
    return await forward_image(
        upload=file,
        target_url=f"{DAMAGE_API_URL}/detect",
        service_name="Damage-OCR",
        conditions=conditions,
        data={"side": side, "corners": corners},  # di sisi belakang yang diperiksa hanya pintunya
    )


@app.post("/api/ai/locking-bar", dependencies=[Depends(may_scan)])
async def check_locking_bar(file: UploadFile = File(...)):
    return await forward_image(
        upload=file,
        target_url=f"{OCR_API_URL}/locking-bar",
        service_name="Cek tiang pintu",
    )
