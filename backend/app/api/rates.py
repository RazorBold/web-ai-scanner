"""Tarif perbaikan. Setiap perubahan menjadi versi baru, dan scan lama tetap memakai versi saat disimpan."""
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.api.auth import get_current_user

router = APIRouter(prefix="/api/rates", tags=["rates"])

Severity = Literal["SLIGHTLY", "MINOR", "MODERATE", "MAJOR"]
Price = Annotated[float, Field(ge=0, le=1_000_000_000, allow_inf_nan=False)]
Factor = Annotated[float, Field(ge=0, le=100, allow_inf_nan=False)]
Size = Annotated[float, Field(ge=0, le=1_000_000, allow_inf_nan=False)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PerCm2(Strict):
    DENT: Price
    DEFORMATION: Price
    RUST: Price
    SCRATCH: Price
    CRACK: Price
    HOLE: Price
    STAIN: Price
    SEAL_ANOMALY: Price


class Multiplier(Strict):
    SLIGHTLY: Factor
    MINOR: Factor
    MODERATE: Factor
    MAJOR: Factor


class AreaLimits(Strict):
    dentModerateCm2: Size
    dentMajorCm2: Size
    rustModerateCm2: Size
    rustMajorCm2: Size

    @model_validator(mode="after")
    def in_order(self):
        if self.dentModerateCm2 > self.dentMajorCm2 or self.rustModerateCm2 > self.rustMajorCm2:
            raise ValueError("Batas moderate harus lebih kecil dari major")
        return self


class ScratchTier(Strict):
    upToCm: Size | None
    severity: Severity
    paintIdr: Price
    metalIdr: Price


class DentTier(Strict):
    upToMm: Size | None
    severity: Severity
    action: str = Field(min_length=1, max_length=80)
    priceIdr: Price


def check_tiers(limits: list[float | None], minimum: float) -> None:
    """Hanya tingkat terakhir yang tanpa batas, dan batasnya harus terus naik."""
    known = [minimum, *limits[:-1]]
    if limits[-1] is not None or None in known or any(a >= b for a, b in zip(known, known[1:])):
        raise ValueError("Batas ukuran harus berurutan dari kecil ke besar")


class Measure(Strict):
    scratchMinCm: Size
    scratchTiers: list[ScratchTier] = Field(min_length=2, max_length=10)
    dentMinMm: Size
    dentTiers: list[DentTier] = Field(min_length=2, max_length=10)
    dentWideCm: Size

    @model_validator(mode="after")
    def in_order(self):
        check_tiers([t.upToCm for t in self.scratchTiers], self.scratchMinCm)
        check_tiers([t.upToMm for t in self.dentTiers], self.dentMinMm)
        return self


class Rules(Strict):
    ratesPerCm2Idr: PerCm2
    severityMultiplier: Multiplier
    areaLimits: AreaLimits
    # Panel dengan karat di atas persentase ini ditagih seluas panelnya. Tarif lama belum memuatnya
    rustLimitPct: float = Field(default=10, ge=1, le=50, allow_inf_nan=False)
    minimumIdr: Price
    measure: Measure
    official: bool  # tarif resmi depo, bukan contoh


class RatesIn(Strict):
    base_id: uuid.UUID  # versi yang sedang dilihat pengguna saat mengubah
    rules: Rules


def rates_site(user: dict) -> tuple[uuid.UUID, bool]:
    """Lokasi yang tarifnya dipakai akun ini, dan boleh tidaknya mengubah."""
    for grant in user["grants"]:
        if grant["role_code"] in ("SUPERVISOR", "ADMIN"):
            return grant["site_id"], True
    if user["grants"]:
        return user["grants"][0]["site_id"], False
    raise HTTPException(status_code=403, detail="Akun ini belum punya lokasi")


async def read_rates(conn, user: dict) -> dict:
    site_id, can_edit = rates_site(user)
    sites = [grant["site_id"] for grant in user["grants"]]
    cursor = await conn.execute(
        """SELECT r.id, r.revision_no, r.rules, r.effective_at, u.display_name AS created_by,
            r.status = 'ACTIVE' AND r.site_id = %s AS active
        FROM rate_versions r JOIN users u ON u.id = r.created_by
        WHERE r.site_id = ANY(%s) AND r.status <> 'DRAFT'
        ORDER BY r.revision_no DESC""",
        (site_id, sites),
    )
    return {"can_edit": can_edit, "versions": await cursor.fetchall()}


@router.get("")
async def list_rates(request: Request, user: dict = Depends(get_current_user)):
    async with request.app.state.db_pool.connection() as conn:
        return await read_rates(conn, user)


@router.post("", status_code=201)
async def save_rates(body: RatesIn, request: Request, user: dict = Depends(get_current_user)):
    site_id, can_edit = rates_site(user)
    if not can_edit:
        raise HTTPException(status_code=403, detail="Hanya supervisor atau admin yang boleh mengubah tarif")
    rules = body.rules.model_dump()
    async with request.app.state.db_pool.connection() as conn:
        # Dikunci, supaya dua orang yang menyimpan bersamaan tidak saling menimpa
        cursor = await conn.execute(
            "SELECT id, rules FROM rate_versions WHERE site_id = %s AND status = 'ACTIVE' FOR UPDATE",
            (site_id,),
        )
        old = await cursor.fetchone()
        if old is None or old["id"] != body.base_id:
            raise HTTPException(status_code=409, detail="Tarif sudah diubah orang lain")
        if old["rules"] != rules:
            new_id = uuid.uuid4()
            await conn.execute(
                """UPDATE rate_versions SET status = 'RETIRED', retired_at = statement_timestamp(),
                    updated_at = statement_timestamp(), resource_version = resource_version + 1
                WHERE id = %s""",
                (old["id"],),
            )
            await conn.execute(
                """INSERT INTO rate_versions (id, site_id, revision_no, calculator_version, rules, created_by)
                SELECT %s, %s, max(revision_no) + 1, 'area-v1', %s, %s
                FROM rate_versions WHERE site_id = %s""",
                (new_id, site_id, Jsonb(rules), user["id"], site_id),
            )
            await conn.execute(
                """UPDATE rate_versions SET status = 'ACTIVE', effective_at = statement_timestamp(),
                    updated_at = statement_timestamp(), resource_version = resource_version + 1
                WHERE id = %s""",
                (new_id,),
            )
            await conn.execute(
                """INSERT INTO audit_events (id, actor_user_id, site_id, resource_type, event_type,
                    resource_id, request_id, changes)
                VALUES (%s, %s, %s, 'rate_version', 'RATES_CHANGED', %s, %s, %s)""",
                (uuid.uuid4(), user["id"], site_id, new_id, uuid.uuid4(),
                 Jsonb({"was": str(old["id"])})),
            )
        return await read_rates(conn, user)
