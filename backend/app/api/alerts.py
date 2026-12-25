"""Tanda alert sudah dibaca, disimpan per akun. Isi alert sendiri dihitung dari data scan."""
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.api.auth import get_current_user

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


class AlertRead(BaseModel):
    inspection_id: uuid.UUID
    kind: Literal["REVIEW", "APPROVED", "FLAGGED"]


class AlertReads(BaseModel):
    alerts: list[AlertRead] = Field(min_length=1, max_length=500)


@router.get("")
async def read_alerts(request: Request, user: dict = Depends(get_current_user)):
    async with request.app.state.db_pool.connection() as conn:
        cursor = await conn.execute(
            """SELECT inspection_id, kind FROM alert_reads WHERE user_id = %s
            ORDER BY read_at DESC LIMIT 1000""",
            (user["id"],),
        )
        return await cursor.fetchall()


@router.post("")
async def mark_read(body: AlertReads, request: Request, user: dict = Depends(get_current_user)):
    sites = [grant["site_id"] for grant in user["grants"]]
    async with request.app.state.db_pool.connection() as conn:
        # Scan dari lokasi lain dilewati
        await conn.execute(
            """INSERT INTO alert_reads (user_id, inspection_id, kind)
            SELECT %s, i.id, a.kind
            FROM unnest(%s::uuid[], %s::text[]) AS a (inspection_id, kind)
            JOIN inspections i ON i.id = a.inspection_id AND i.site_id = ANY(%s)
            ON CONFLICT DO NOTHING""",
            (user["id"], [a.inspection_id for a in body.alerts], [a.kind for a in body.alerts], sites),
        )
    return {"status": "read"}
