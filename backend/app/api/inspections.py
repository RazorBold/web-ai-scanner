import uuid
from typing import Literal

import psycopg
from psycopg.types.json import Jsonb
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import AwareDatetime, BaseModel, Field, field_validator, model_validator

from app.api.auth import get_current_user
from app.api.files import scan_site
from app.core.surface import valid_corners

router = APIRouter(prefix="/api/inspections", tags=["inspections"])

# Akun milik pemindai otomatis. Tidak punya password, jadi tidak bisa dipakai login.
CCTV_LOGIN = "cctv"

# Setiap sumber foto punya gate sendiri di database
GATE_BY_SOURCE = {
    "Mobile Camera": "Yard inspection bay",
    "Batch Upload": "Batch audit queue",
    "Gate CCTV": "Gate CCTV lane",
    "Gantry Portal": "Gantry portal lane",
}


# Bentuk data satu kerusakan
class DefectIn(BaseModel):
    type: Literal["DENT", "DEFORMATION", "RUST", "SCRATCH", "CRACK", "HOLE", "STAIN", "SEAL_ANOMALY"]
    severity: Literal["SLIGHTLY", "MINOR", "MODERATE", "MAJOR"]
    confidence: float = Field(ge=0, le=1)
    x: float = Field(ge=0, lt=100)
    y: float = Field(ge=0, lt=100)
    w: float = Field(gt=0, le=100)
    h: float = Field(gt=0, le=100)
    area_cm2: float = Field(ge=0, le=100_000_000)
    length_cm: float | None = Field(default=None, ge=0, le=5000)


# Hasil cek satu tiang pintu, diurutkan dari kiri ke kanan
class LockingBarIn(BaseModel):
    photo_no: int = Field(ge=1, le=99)
    status: Literal["LURUS", "BENGKOK", "CEK MANUAL"]
    ai_status: Literal["LURUS", "BENGKOK", "CEK MANUAL"]
    curve_percent: float | None = Field(default=None, ge=0, le=100)


# Bentuk data satu foto
class CaptureIn(BaseModel):
    side: Literal["LEFT", "TOP", "RIGHT", "REAR"]
    asset_id: uuid.UUID
    defects: list[DefectIn] = Field(default=[], max_length=500)
    locking_bars: list[LockingBarIn] | None = Field(default=None, max_length=20)
    # Lebar nyata yang terlihat, dari kalibrasi kamera CCTV
    scene_width_cm: float | None = Field(default=None, ge=20, le=5000)
    # Sudut kontainer dalam % foto: kiri atas, kanan atas, kanan bawah, kiri bawah
    container_corners: list[tuple[float, float]] | None = None

    @field_validator("container_corners")
    @classmethod
    def corners_must_fit(cls, value):
        if value is not None and not valid_corners(value):
            raise ValueError("Sudut kontainer tidak valid")
        return value

    @model_validator(mode="after")
    def bars_only_at_rear(self):
        if self.locking_bars is not None and self.side != "REAR":
            raise ValueError("Tiang pintu hanya ada di foto belakang")
        return self


# Angka terakhir nomor kontainer dihitung dari 10 karakter sebelumnya (ISO 6346)
def check_digit(number: str) -> int:
    # Nilai huruf A=10 dan seterusnya, melewati kelipatan 11
    letters = [n for n in range(10, 39) if n % 11]
    values = [int(c) if c.isdigit() else letters[ord(c) - ord("A")] for c in number[:10]]
    return sum(value * 2**i for i, value in enumerate(values)) % 11 % 10


# Bentuk data satu scan lengkap
class InspectionIn(BaseModel):
    # Kosong hanya dari pemindai otomatis, kalau nomornya tidak terbaca
    container_number: str | None = Field(pattern=r"^[A-Z]{4}[0-9]{7}$")
    iso_code: str | None = Field(default=None, pattern=r"^[A-Z0-9]{4}$")
    trailer_plate: str | None = Field(default=None, max_length=24)
    stage: Literal["At Entry", "At Exit", "In Yard"]
    source: Literal["Mobile Camera", "Batch Upload", "Gate CCTV", "Gantry Portal"]
    captures: list[CaptureIn] = Field(min_length=1, max_length=4)
    # Jam gambar diambil dari CCTV. Bisa lebih lama dari sekarang kalau diambil dari rekaman.
    taken_at: AwareDatetime | None = None

    @field_validator("container_number")
    @classmethod
    def number_must_match_check_digit(cls, value: str | None) -> str | None:
        if value and check_digit(value) != int(value[10]):
            raise ValueError("Check digit nomor kontainer tidak cocok")
        return value


# Cara luasnya dihitung, urutannya sama dengan area_cm2 di core/measure.py
def formula(capture: CaptureIn) -> str:
    return "camera-scale-v1" if capture.scene_width_cm else "container-corners-v1" if capture.container_corners else "iso-length-v1"


# Jaga agar kotak kerusakan tidak keluar dari foto
def fit(start: float, size: float) -> tuple[float, float]:
    start = round(min(start, 99.99), 4)
    return start, round(max(min(size, 100 - start), 0.0001), 4)


@router.post("", status_code=201)
async def create(body: InspectionIn, request: Request, user: dict = Depends(get_current_user)):
    if body.container_number is None:
        raise HTTPException(status_code=422, detail="Nomor kontainer wajib diisi")
    return await save_inspection(request.app.state.db_pool, user, body)


async def save_inspection(pool, user: dict, body: InspectionIn) -> dict:
    if len({c.side for c in body.captures}) != len(body.captures):
        raise HTTPException(status_code=400, detail="Sisi foto tidak boleh dobel")
    if body.taken_at and body.source != "Gate CCTV":
        raise HTTPException(status_code=400, detail="Waktu pengambilan hanya untuk gambar CCTV")
    if body.source != "Gate CCTV" and any(c.scene_width_cm for c in body.captures):
        raise HTTPException(status_code=400, detail="Kalibrasi hanya untuk gambar CCTV")
    site_id = scan_site(user)
    inspection_id, lineage_id = uuid.uuid4(), uuid.uuid4()
    marker = 0
    try:
        async with pool.connection() as conn:
            # 1. Cari gate dan tarif, lalu cek hak pengguna
            cursor = await conn.execute(
                """SELECT g.id AS gate_id, r.id AS rate_id,
                    lock_inspection_grant(%s, g.site_id, g.id, %s) AS allowed
                FROM gates g JOIN rate_versions r ON r.site_id = g.site_id AND r.status = 'ACTIVE'
                WHERE g.site_id = %s AND g.name = %s AND g.enabled""",
                (user["id"], user["id"], site_id, GATE_BY_SOURCE[body.source]),
            )
            ref = await cursor.fetchone()
            if ref is None:
                raise HTTPException(status_code=409, detail="Gate atau tarif belum tersedia")
            if not ref["allowed"]:
                raise HTTPException(status_code=403, detail="Akun ini tidak boleh melakukan scan")

            # 2. Simpan data inspeksi
            await conn.execute(
                "INSERT INTO inspection_lineages (id, site_id, stage) VALUES (%s, %s, %s)",
                (lineage_id, site_id, body.stage),
            )
            await conn.execute(
                """INSERT INTO inspections (id, lineage_id, site_id, revision_no, gate_id, stage,
                    source, container_number, iso_code, trailer_plate, rate_version_id,
                    captured_by_user_id, next_marker_no, surveyed_at)
                VALUES (%s, %s, %s, 1, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                    LEAST(COALESCE(%s::timestamptz, statement_timestamp()), statement_timestamp()))""",
                (inspection_id, lineage_id, site_id, ref["gate_id"], body.stage, body.source,
                 body.container_number, body.iso_code, body.trailer_plate or None, ref["rate_id"],
                 user["id"], sum(len(c.defects) for c in body.captures) + 1, body.taken_at),
            )

            # 3. Simpan foto tiap sisi
            for capture in body.captures:
                capture_id = uuid.uuid4()
                await conn.execute(
                    """INSERT INTO captures (id, inspection_id, site_id, side, original_asset_id,
                        canonical_asset_id, canonical_profile, uploaded_by, captured_at,
                        locking_bars, scene_width_cm, container_corners)
                    VALUES (%s, %s, %s, %s, %s, %s, 'original-v1', %s, %s, %s, %s, %s)""",
                    (capture_id, inspection_id, site_id, capture.side, capture.asset_id,
                     capture.asset_id, user["id"], body.taken_at,
                     None if capture.locking_bars is None
                     else Jsonb([bar.model_dump() for bar in capture.locking_bars]), capture.scene_width_cm,
                     capture.container_corners and Jsonb(capture.container_corners)),
                )

                # 4. Simpan kerusakan yang ditemukan AI di foto itu
                for d in capture.defects:
                    marker += 1
                    (x, w), (y, h) = fit(d.x, d.w), fit(d.y, d.h)
                    await conn.execute(
                        """INSERT INTO defects (id, inspection_id, capture_id, marker_number,
                            damage_type, severity, source, confidence, bbox_x, bbox_y, bbox_w, bbox_h,
                            estimated_area_cm2, estimated_length_cm, measurement_formula_version, created_by)
                        VALUES (%s, %s, %s, %s, %s, %s, 'AI', %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                        (uuid.uuid4(), inspection_id, capture_id, marker, d.type, d.severity,
                         d.confidence, x, y, w, h, d.area_cm2, d.length_cm,
                         formula(capture), user["id"]),
                    )
    except psycopg.errors.ForeignKeyViolation as exc:
        raise HTTPException(status_code=400, detail="Foto belum tersimpan") from exc
    return {"id": inspection_id}


@router.get("")
async def list_inspections(request: Request, user: dict = Depends(get_current_user)):
    # Hanya tampilkan data dari lokasi milik pengguna
    sites = [grant["site_id"] for grant in user["grants"]]
    async with request.app.state.db_pool.connection() as conn:
        cursor = await conn.execute(
            """
            SELECT i.id, i.container_number, i.iso_code, i.trailer_plate, i.stage, i.source,
                i.status, i.seal_status, i.hazmat_status, i.surveyed_at, i.rate_version_id,
                g.name AS gate_name, u.display_name AS captured_by, u.id AS captured_by_id,
                u.login_key = %s AS automatic,
                s.display_name AS reviewed_by, i.submitted_at AS reviewed_at,
                COALESCE((
                    SELECT json_agg(json_build_object(
                        'side', c.side, 'asset_id', c.canonical_asset_id,
                        'uploaded_at', c.uploaded_at, 'width', f.width_px, 'height', f.height_px,
                        'locking_bars', c.locking_bars, 'scene_width_cm', c.scene_width_cm,
                        'container_corners', c.container_corners,
                        'defects', COALESCE((
                            SELECT json_agg(json_build_object(
                                'id', d.id, 'marker_number', d.marker_number,
                                'type', d.damage_type, 'severity', d.severity,
                                'source', d.source, 'confidence', d.confidence,
                                'damage_age', d.damage_age,
                                'x', d.bbox_x, 'y', d.bbox_y, 'w', d.bbox_w, 'h', d.bbox_h,
                                'area_cm2', COALESCE(d.manual_area_cm2, d.estimated_area_cm2),
                                'estimated_area_cm2', d.estimated_area_cm2,
                                'area_measured', d.manual_area_cm2 IS NOT NULL,
                                'length_cm', COALESCE(d.manual_length_cm, d.estimated_length_cm),
                                'depth_mm', d.manual_depth_mm, 'to_metal', d.to_metal,
                                'tolerated', r.tolerated, 'billable', r.billable
                            ) ORDER BY d.marker_number)
                            FROM defects d
                            LEFT JOIN defect_reviews r ON r.defect_id = d.id AND r.invalidated_at IS NULL
                            WHERE d.capture_id = c.id AND d.deleted_at IS NULL
                        ), '[]'::json)
                    ))
                    FROM captures c JOIN file_assets f ON f.id = c.canonical_asset_id
                    WHERE c.inspection_id = i.id AND c.detached_at IS NULL
                ), '[]'::json) AS captures
            FROM inspections i
            JOIN gates g ON g.id = i.gate_id
            JOIN users u ON u.id = i.captured_by_user_id
            LEFT JOIN users s ON s.id = i.submitted_by
            WHERE i.site_id = ANY(%s) AND i.status <> 'CANCELLED'
            ORDER BY i.created_at DESC, i.id DESC
            LIMIT 200
            """,
            (CCTV_LOGIN, sites),
        )
        return await cursor.fetchall()
