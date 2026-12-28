"""Menyimpan koreksi, marker, keputusan, dan persetujuan. Setiap perubahan dicatat di audit_events."""
import hashlib
import json
import uuid
from contextlib import asynccontextmanager
from decimal import Decimal
from typing import Literal

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field, field_validator, model_validator

from app.api.auth import get_current_user
from app.api.inspections import CCTV_LOGIN, DefectIn, check_digit, fit

router = APIRouter(prefix="/api/inspections/{inspection_id}", tags=["reviews"])

DefectType = Literal["DENT", "DEFORMATION", "RUST", "SCRATCH", "CRACK", "HOLE", "STAIN", "SEAL_ANOMALY"]
Severity = Literal["SLIGHTLY", "MINOR", "MODERATE", "MAJOR"]
DamageAge = Literal["NEW", "EXISTING"]
MEASURE_NOTE = "Diukur petugas"


# Wajar atau tidak, dan ditagih atau tidak: selalu dikirim berpasangan
class Decision(BaseModel):
    tolerated: bool
    billable: bool

    @model_validator(mode="after")
    def not_both(self):
        if self.tolerated and self.billable:
            raise ValueError("Kerusakan yang wajar tidak boleh ditagih")
        return self


class NumberPatch(BaseModel):
    container_number: str | None = Field(default=None, pattern=r"^[A-Z]{4}[0-9]{7}$")
    iso_code: str | None = Field(default=None, pattern=r"^[A-Z0-9]{4}$")
    trailer_plate: str | None = Field(default=None, max_length=24)

    @field_validator("container_number")
    @classmethod
    def must_match_check_digit(cls, value: str | None) -> str:
        if value is None or check_digit(value) != int(value[10]):
            raise ValueError("Check digit nomor kontainer tidak cocok")
        return value


# Kolom yang tidak dikirim berarti tidak diubah; ukuran null berarti dikosongkan
class DefectPatch(BaseModel):
    type: DefectType | None = None
    severity: Severity | None = None
    damage_age: DamageAge | None = None
    area_cm2: float | None = Field(default=None, ge=0, le=1_000_000)  # diukur petugas
    length_cm: float | None = Field(default=None, ge=0, le=5000)
    depth_mm: float | None = Field(default=None, ge=0, le=1000)
    to_metal: bool | None = None
    review: Decision | None = None  # null berarti keputusannya dibatalkan


class MarkerIn(DefectIn):
    confidence: float | None = None  # hanya untuk hasil AI
    side: Literal["LEFT", "TOP", "RIGHT", "REAR"]
    damage_age: DamageAge
    measured_length: bool = False  # panjang diukur petugas, bukan perkiraan dari kotak
    depth_mm: float | None = Field(default=None, ge=0, le=1000)
    to_metal: bool | None = None


class DefectDecision(Decision):
    defect_id: uuid.UUID
    damage_age: DamageAge | None = None


class StatusIn(BaseModel):
    status: Literal["APPROVED", "FLAGGED"]
    decisions: list[DefectDecision] = Field(default=[], max_length=2000)


@asynccontextmanager
async def editing(request: Request, user: dict, inspection_id: uuid.UUID):
    """Kunci satu scan selama diubah. Kalau ada yang gagal, semua perubahan dibatalkan."""
    sites = [grant["site_id"] for grant in user["grants"]]
    try:
        async with request.app.state.db_pool.connection() as conn:
            cursor = await conn.execute(
                # Scan otomatis tidak punya pemilik, jadi semua petugas di lokasi itu boleh membetulkannya
                """SELECT id, site_id, gate_id, status, container_number, iso_code, trailer_plate,
                    evidence_version, next_marker_no,
                    lock_inspection_grant(%(me)s, site_id, gate_id,
                        CASE WHEN captured_by_user_id = (SELECT id FROM users WHERE login_key = %(cctv)s)
                        THEN %(me)s ELSE captured_by_user_id END) AS allowed
                FROM inspections WHERE id = %(id)s AND site_id = ANY(%(sites)s) FOR UPDATE""",
                {"me": user["id"], "cctv": CCTV_LOGIN, "id": inspection_id, "sites": sites},
            )
            scan = await cursor.fetchone()
            if scan is None:
                raise HTTPException(status_code=404, detail="Scan tidak ditemukan")
            if not scan["allowed"]:
                raise HTTPException(status_code=403, detail="Akun ini tidak boleh mengubah scan ini")
            if scan["status"] in ("APPROVED", "CANCELLED"):
                raise HTTPException(status_code=409, detail="Scan sudah disetujui dan terkunci")
            yield conn, scan
    except psycopg.errors.CheckViolation as exc:
        raise HTTPException(status_code=409, detail="Perubahan ditolak aturan database") from exc


def is_supervisor(user: dict, scan: dict) -> bool:
    return any(g["role_code"] == "SUPERVISOR" and g["site_id"] == scan["site_id"]
               and g["gate_id"] in (None, scan["gate_id"]) for g in user["grants"])


async def touch(conn, scan: dict, evidence: bool) -> None:
    await conn.execute(
        """UPDATE inspections SET resource_version = resource_version + 1,
            evidence_version = evidence_version + %s, updated_at = statement_timestamp()
        WHERE id = %s""",
        (int(evidence), scan["id"]),
    )


async def record(conn, scan: dict, user: dict, event: str, changes: dict,
                 defect_id: uuid.UUID | None = None) -> None:
    await conn.execute(
        """INSERT INTO audit_events (id, actor_user_id, site_id, inspection_id, resource_type,
            event_type, resource_id, request_id, changes)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)""",
        (uuid.uuid4(), user["id"], scan["site_id"], scan["id"],
         "defect" if defect_id else "inspection", event, defect_id or scan["id"], uuid.uuid4(),
         Jsonb(changes, dumps=lambda v: json.dumps(v, default=str))),
    )


# Keadaan kerusakan yang menjadi dasar keputusan
BASIS = """damage_type, severity, damage_age, estimated_area_cm2, manual_area_cm2,
    estimated_length_cm, manual_length_cm, manual_depth_mm, to_metal"""


async def save_decision(conn, scan: dict, user: dict, defect_id: uuid.UUID, decision: Decision) -> None:
    cursor = await conn.execute(f"SELECT {BASIS} FROM defects WHERE id = %s", (defect_id,))
    basis = json.dumps(await cursor.fetchone(), default=str, sort_keys=True)
    await conn.execute(
        """INSERT INTO defect_reviews (defect_id, inspection_id, tolerated, billable,
            decided_by, decided_at, decision_basis_hash)
        VALUES (%s, %s, %s, %s, %s, statement_timestamp(), %s)
        ON CONFLICT (defect_id) DO UPDATE SET tolerated = EXCLUDED.tolerated,
            billable = EXCLUDED.billable, decided_by = EXCLUDED.decided_by,
            decided_at = EXCLUDED.decided_at, invalidated_at = NULL,
            decision_basis_hash = EXCLUDED.decision_basis_hash""",
        (defect_id, scan["id"], decision.tolerated, decision.billable, user["id"],
         hashlib.sha256(basis.encode()).digest()),
    )


@router.patch("")
async def correct_number(inspection_id: uuid.UUID, body: NumberPatch, request: Request,
                         user: dict = Depends(get_current_user)):
    async with editing(request, user, inspection_id) as (conn, scan):
        new = {k: v or None for k, v in body.model_dump(exclude_unset=True).items()}
        changes = {k: [scan[k], v] for k, v in new.items() if scan[k] != v}
        if changes:
            now = {**scan, **new}
            await conn.execute(
                """UPDATE inspections SET container_number = %s, iso_code = %s, trailer_plate = %s
                WHERE id = %s""",
                (now["container_number"], now["iso_code"], now["trailer_plate"], scan["id"]),
            )
            await touch(conn, scan, evidence=True)
            await record(conn, scan, user, "NUMBER_CORRECTED", changes)
    return {"status": "saved"}


@router.delete("")
async def delete_scan(inspection_id: uuid.UUID, request: Request, user: dict = Depends(get_current_user)):
    """Hapus scan dari semua halaman. Baris dan fotonya tetap ada di database sebagai jejak."""
    sites = [g["site_id"] for g in user["grants"] if g["role_code"] == "ADMIN"]
    if not sites:
        raise HTTPException(status_code=403, detail="Hanya admin yang boleh menghapus scan")
    async with request.app.state.db_pool.connection() as conn:
        cursor = await conn.execute(
            """SELECT id, site_id, status, container_number, stage FROM inspections
            WHERE id = %s AND site_id = ANY(%s) AND status <> 'CANCELLED' FOR UPDATE""",
            (inspection_id, sites),
        )
        scan = await cursor.fetchone()
        if scan is None:
            raise HTTPException(status_code=404, detail="Scan tidak ditemukan")
        # Sekaligus dalam satu perintah, karena setelah CANCELLED database mengunci barisnya
        try:
            await conn.execute(
                """UPDATE inspections SET status = 'CANCELLED', resource_version = resource_version + 1,
                    updated_at = statement_timestamp() WHERE id = %s""",
                (scan["id"],),
            )
        except psycopg.errors.CheckViolation as exc:  # migrasi 011 belum dijalankan
            raise HTTPException(status_code=409, detail="Database belum mengizinkan scan yang disetujui dihapus") from exc
        await record(conn, scan, user, "CANCELLED",
                     {"status": [scan["status"], "CANCELLED"], "container_number": scan["container_number"],
                      "stage": scan["stage"]})
    return {"status": "deleted"}


@router.post("/defects", status_code=201)
async def add_marker(inspection_id: uuid.UUID, body: MarkerIn, request: Request,
                     user: dict = Depends(get_current_user)):
    defect_id = uuid.uuid4()
    async with editing(request, user, inspection_id) as (conn, scan):
        cursor = await conn.execute(
            "SELECT id FROM captures WHERE inspection_id = %s AND side = %s AND detached_at IS NULL",
            (scan["id"], body.side),
        )
        capture = await cursor.fetchone()
        if capture is None:
            raise HTTPException(status_code=409, detail="Sisi ini belum punya foto")
        marker = scan["next_marker_no"]
        (x, w), (y, h) = fit(body.x, body.w), fit(body.y, body.h)
        depth = body.depth_mm if body.type in ("DENT", "DEFORMATION") else None
        to_metal = body.to_metal if body.type == "SCRATCH" else None
        length = body.length_cm if body.measured_length else None
        measured = length is not None or depth is not None
        await conn.execute(
            """INSERT INTO defects (id, inspection_id, capture_id, marker_number, damage_type,
                severity, damage_age, source, bbox_x, bbox_y, bbox_w, bbox_h, estimated_area_cm2,
                estimated_length_cm, manual_length_cm, manual_depth_mm, to_metal, measurement_note,
                measurement_by, measurement_at, measurement_formula_version, created_by)
            VALUES (%s, %s, %s, %s, %s, %s, %s, 'MANUAL', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                %s, CASE WHEN %s THEN statement_timestamp() END, 'iso-length-v1', %s)""",
            (defect_id, scan["id"], capture["id"], marker, body.type, body.severity,
             body.damage_age, x, y, w, h, body.area_cm2,
             None if body.measured_length else body.length_cm, length, depth, to_metal,
             MEASURE_NOTE if measured else None, user["id"] if measured else None, measured, user["id"]),
        )
        await conn.execute(
            "UPDATE inspections SET next_marker_no = next_marker_no + 1 WHERE id = %s", (scan["id"],))
        await touch(conn, scan, evidence=True)
        await record(conn, scan, user, "MARKER_ADDED", body.model_dump(exclude_none=True), defect_id)
    return {"id": defect_id, "marker_number": marker}


async def get_defect(conn, scan: dict, defect_id: uuid.UUID) -> dict:
    cursor = await conn.execute(
        """SELECT damage_type, severity, damage_age, manual_area_cm2, manual_length_cm,
            manual_depth_mm, to_metal, measurement_by, measurement_at
        FROM defects WHERE id = %s AND inspection_id = %s AND deleted_at IS NULL""",
        (defect_id, scan["id"]),
    )
    defect = await cursor.fetchone()
    if defect is None:
        raise HTTPException(status_code=404, detail="Kerusakan tidak ditemukan")
    return defect


@router.patch("/defects/{defect_id}")
async def edit_defect(inspection_id: uuid.UUID, defect_id: uuid.UUID, body: DefectPatch,
                      request: Request, user: dict = Depends(get_current_user)):
    async with editing(request, user, inspection_id) as (conn, scan):
        old = await get_defect(conn, scan, defect_id)
        # Operator hanya boleh memutuskan tidak ditagih, dan tidak mengganti tagihan supervisor
        if body.review and not is_supervisor(user, scan):
            cursor = await conn.execute(
                "SELECT 1 FROM defect_reviews WHERE defect_id = %s AND billable AND invalidated_at IS NULL",
                (defect_id,),
            )
            if body.review.billable or await cursor.fetchone():
                raise HTTPException(status_code=403, detail="Tagihan hanya diputuskan supervisor")
        sent = body.model_dump(exclude_unset=True, exclude={"review"})
        new = dict(old)
        for name, column in (("type", "damage_type"), ("severity", "severity"),
                             ("damage_age", "damage_age")):
            if sent.get(name):
                new[column] = sent[name]
        for name, column in (("area_cm2", "manual_area_cm2"), ("length_cm", "manual_length_cm"),
                             ("depth_mm", "manual_depth_mm"), ("to_metal", "to_metal")):
            if name in sent:
                value = sent[name]
                new[column] = Decimal(str(round(value, 3))) if isinstance(value, float) else value
        # Kedalaman hanya untuk penyok, logam terbuka hanya untuk goresan
        if new["damage_type"] not in ("DENT", "DEFORMATION"):
            new["manual_depth_mm"] = None
        if new["damage_type"] != "SCRATCH":
            new["to_metal"] = None

        changes = {k: [old[k], v] for k, v in new.items() if old[k] != v}
        if changes:
            sizes = ("manual_area_cm2", "manual_length_cm", "manual_depth_mm")
            has_size = any(new[k] is not None for k in sizes)
            resized = any(k in changes for k in sizes)
            await conn.execute(
                """UPDATE defects SET damage_type = %(damage_type)s, severity = %(severity)s,
                    damage_age = %(damage_age)s, manual_area_cm2 = %(manual_area_cm2)s,
                    manual_length_cm = %(manual_length_cm)s,
                    manual_depth_mm = %(manual_depth_mm)s, to_metal = %(to_metal)s,
                    measurement_note = CASE WHEN %(has_size)s THEN COALESCE(measurement_note, %(note)s) END,
                    measurement_by = CASE WHEN NOT %(has_size)s THEN NULL
                        WHEN %(resized)s THEN %(actor)s ELSE measurement_by END,
                    measurement_at = CASE WHEN NOT %(has_size)s THEN NULL
                        WHEN %(resized)s THEN statement_timestamp() ELSE measurement_at END,
                    measurement_revision = measurement_revision + %(resized)s::int,
                    updated_at = statement_timestamp()
                WHERE id = %(id)s""",
                {**new, "has_size": has_size, "resized": resized, "note": MEASURE_NOTE,
                 "actor": user["id"], "id": defect_id},
            )
            # Dasar keputusan berubah, jadi keputusan lama tidak berlaku lagi
            await conn.execute(
                """UPDATE defect_reviews SET invalidated_at = statement_timestamp()
                WHERE defect_id = %s AND invalidated_at IS NULL""",
                (defect_id,),
            )
        if "review" in body.model_fields_set and body.review is None:
            cursor = await conn.execute(
                """UPDATE defect_reviews SET invalidated_at = statement_timestamp()
                WHERE defect_id = %s AND invalidated_at IS NULL""",
                (defect_id,),
            )
            if cursor.rowcount:
                changes["review"] = None
        if body.review:
            await save_decision(conn, scan, user, defect_id, body.review)
            changes["review"] = body.review.model_dump()
        if changes:
            await touch(conn, scan, evidence=set(changes) != {"review"})
            await record(conn, scan, user, "DEFECT_EDITED", changes, defect_id)
    return {"status": "saved"}


@router.delete("/defects/{defect_id}")
async def delete_defect(inspection_id: uuid.UUID, defect_id: uuid.UUID, request: Request,
                        user: dict = Depends(get_current_user)):
    async with editing(request, user, inspection_id) as (conn, scan):
        old = await get_defect(conn, scan, defect_id)
        # Hanya disembunyikan; barisnya tetap ada sebagai jejak
        await conn.execute(
            """UPDATE defects SET deleted_at = statement_timestamp(), updated_at = statement_timestamp()
            WHERE id = %s""",
            (defect_id,),
        )
        await touch(conn, scan, evidence=True)
        await record(conn, scan, user, "MARKER_REMOVED", {"was": old}, defect_id)
    return {"status": "saved"}


@router.post("/status")
async def set_status(inspection_id: uuid.UUID, body: StatusIn, request: Request,
                     user: dict = Depends(get_current_user)):
    async with editing(request, user, inspection_id) as (conn, scan):
        if not is_supervisor(user, scan):
            raise HTTPException(status_code=403, detail="Hanya supervisor yang boleh Approve atau Flag")
        if body.status == scan["status"]:
            return {"status": "saved"}
        number = scan["container_number"]
        if body.status == "APPROVED":
            if not number or check_digit(number) != int(number[10]):
                raise HTTPException(status_code=422, detail="Betulkan nomor kontainer sebelum disetujui")
            for d in body.decisions:
                await get_defect(conn, scan, d.defect_id)
                if d.damage_age:
                    await conn.execute(
                        "UPDATE defects SET damage_age = %s, updated_at = statement_timestamp() WHERE id = %s",
                        (d.damage_age, d.defect_id),
                    )
                await save_decision(conn, scan, user, d.defect_id, d)
            if body.decisions:
                await touch(conn, scan, evidence=True)
            cursor = await conn.execute(
                """SELECT count(*) AS n FROM defects d
                LEFT JOIN defect_reviews r ON r.defect_id = d.id AND r.invalidated_at IS NULL
                WHERE d.inspection_id = %s AND d.deleted_at IS NULL AND r.defect_id IS NULL""",
                (scan["id"],),
            )
            if (await cursor.fetchone())["n"]:
                raise HTTPException(status_code=409, detail="Masih ada kerusakan yang belum diputuskan")

        # Aturan database: setiap keputusan harus lewat PENDING_REVIEW dulu
        await conn.execute(
            """UPDATE inspections SET status = 'PENDING_REVIEW', submitted_by = %s,
                submitted_at = statement_timestamp(), attested_evidence_version = evidence_version,
                attested_sides = (SELECT array_agg(side ORDER BY side) FROM captures
                    WHERE inspection_id = %s AND detached_at IS NULL)
            WHERE id = %s""",
            (user["id"], scan["id"], scan["id"]),
        )
        await conn.execute(
            """UPDATE inspections SET status = %s, resource_version = resource_version + 1,
                updated_at = statement_timestamp() WHERE id = %s""",
            (body.status, scan["id"]),
        )
        await record(conn, scan, user, body.status,
                     {"status": [scan["status"], body.status],
                      "decisions": [d.model_dump() for d in body.decisions]})
    return {"status": "saved"}
