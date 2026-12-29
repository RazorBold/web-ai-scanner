"""Pemindai otomatis: melihat kontainer lewat di CCTV, memeriksanya dengan AI, lalu menyimpannya.

Dijalankan terpisah dari API: python -m app.gate_scanner
1. Setiap kamera dibandingkan dengan pemandangan kosongnya. Kalau sebagian besar gambarnya tertutup,
   berarti ada kendaraan lewat.
2. Selama kendaraan lewat, gambar paling tajam dari setiap kamera dikumpulkan. Setelah jalurnya
   kosong lagi, gambarnya ditulis ke folder antrean.
3. Antrean diperiksa satu per satu. Kalau AI atau database mati, gambarnya tetap menunggu.
"""
import asyncio
import json
import logging
import os
import shutil
import threading
import time
import uuid
from collections import Counter
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher

# Dibaca OpenCV saat membuka video, jadi harus diisi sebelum cv2 dimuat
os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp")
os.environ.setdefault("OPENCV_FFMPEG_LOGLEVEL", "-8")

import cv2
import httpx
import numpy as np
import psycopg
from psycopg_pool import PoolTimeout

from app.api.files import store_photo
from app.api.inspections import CCTV_LOGIN, InspectionIn, check_digit, save_inspection
from app.core.config import settings
from app.core.database import create_pool
from app.core.measure import DEFAULT_LIMITS, area_cm2, severity
from app.core.surface import corners_from_ai
from app.core.weather import camera_view, prepare, scale_for

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("pemindai")

# Angka-angka ini perlu dicocokkan lagi setelah kamera asli terpasang
SAMPLE_SECONDS = 0.2      # gambar diperiksa 5 kali per detik
COVERED = 0.25            # bagian gambar yang berubah supaya dianggap ada kendaraan
CLEAR_SECONDS = 5         # semua kamera kosong selama ini berarti kendaraannya sudah lewat
MAX_PASS_SECONDS = 180
STILL_SECONDS = 60        # tidak bergerak selama ini berarti pemandangannya memang berubah
MAX_FRAMES = 24           # gambar yang disimpan per kamera untuk satu kendaraan
MAX_REAR_FRAMES = 48      # kamera belakang lebih banyak, untuk membaca nomor
EXTRA_READS = 6           # gambar tambahan yang dibaca kalau nomornya masih ragu
SAME_PASS = timedelta(minutes=10)  # nomor yang sama di jalur yang sama tidak disimpan dua kali
RETRY_SECONDS = 15
MAX_ATTEMPTS = 5

DAMAGE_TYPES = {
    "deformation": "DEFORMATION", "rust": "RUST", "dent": "DENT", "scratch": "SCRATCH",
    "crack": "CRACK", "hole": "HOLE", "stain": "STAIN", "seal": "SEAL_ANOMALY", "seal_anomaly": "SEAL_ANOMALY",
}
QUEUE = settings.scanner_dir / "antrean"
FAILED = settings.scanner_dir / "gagal"


def read_lanes(text: str) -> dict[str, dict[str, str]]:
    """'At Exit=REAR:rear,LEFT:left;...' menjadi {arah: {sisi: nama kamera}}."""
    lanes = {}
    for lane in filter(None, (part.strip() for part in text.split(";"))):
        stage, cameras = lane.split("=")
        sides = dict(camera.strip().split(":") for camera in cameras.split(","))
        if stage not in ("At Exit", "At Entry") or not set(sides) <= {"REAR", "LEFT", "RIGHT", "TOP"}:
            raise ValueError(f"GATE_LANES salah: {lane}")
        lanes[stage] = sides
    return lanes


class Scene:
    """Membandingkan gambar dengan pemandangan kosong kamera itu."""

    def __init__(self):
        self.empty = self.last = None
        self.moved_at = 0.0

    def covered(self, gray: np.ndarray, now: float) -> float:
        small = cv2.GaussianBlur(cv2.resize(gray, (160, 90), interpolation=cv2.INTER_AREA), (5, 5), 0).astype(np.float32)
        if self.empty is None:
            self.empty, self.last, self.moved_at = small, small, now
            return 0.0
        change = small - self.empty
        change -= np.median(change)  # lampu atau awan mengubah seluruh gambar, bukan kendaraan
        part = float((np.abs(change) > 25).mean())
        if (np.abs(small - self.last) > 12).mean() > 0.01:
            self.moved_at = now
        self.last = small
        if part < COVERED / 2:
            self.empty = 0.95 * self.empty + 0.05 * small
        elif now - self.moved_at > STILL_SECONDS:
            self.empty, part = small, 0.0
        return part


class Lane:
    """Mengumpulkan gambar satu kendaraan dari semua kamera di satu jalur."""

    def __init__(self, stage: str):
        self.stage = stage
        self.lock = threading.Lock()
        self.reset()

    def reset(self):
        self.frames: dict[str, list[dict]] = {}
        self.step: dict[str, float] = {}
        self.started = self.seen = None

    def add(self, side: str, now: float, part: float, sharp: float, image: np.ndarray) -> None:
        with self.lock:
            if self.started is None:
                self.started = now
                log.info("%s: ada kendaraan lewat", self.stage)
            self.seen = now
            frames, step = self.frames.setdefault(side, []), self.step.setdefault(side, 0.5)
            slot = int((now - self.started) / step)
            if frames and frames[-1]["slot"] == slot and frames[-1]["sharp"] >= sharp:
                return
            ok, jpg = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 92])
            if not ok:
                return
            if frames and frames[-1]["slot"] == slot:
                frames.pop()
            frames.append({"side": side, "time": now, "part": part, "sharp": sharp, "slot": slot, "jpg": jpg.tobytes()})
            if len(frames) > (MAX_REAR_FRAMES if side == "REAR" else MAX_FRAMES):  # kendaraan lama: jarak antar gambar dilebarkan dua kali
                self.step[side] = step * 2
                best: dict[int, dict] = {}
                for frame in frames:
                    frame["slot"] = int((frame["time"] - self.started) / self.step[side])
                    if frame["slot"] not in best or frame["sharp"] > best[frame["slot"]]["sharp"]:
                        best[frame["slot"]] = frame
                self.frames[side] = list(best.values())

    def finished(self, now: float) -> list[dict] | None:
        with self.lock:
            if self.started is None or (now - self.seen < CLEAR_SECONDS and now - self.started < MAX_PASS_SECONDS):
                return None
            frames = [frame for side in self.frames.values() for frame in side]
            self.reset()
            return frames


def sending(camera: str) -> bool:
    """Ditanya dulu ke server video, karena membuka kamera yang mati menahan kamera lain."""
    try:
        answer = httpx.get(f"http://{settings.video_host}:9997/v3/paths/get/{camera}", timeout=5, trust_env=False)
        return answer.status_code == 200 and answer.json().get("ready", False)
    except (httpx.HTTPError, ValueError):
        return False


def watch(lane: Lane, side: str, camera: str) -> None:
    """Satu kamera, terus menyambung lagi kalau videonya putus."""
    url = f"rtsp://{settings.video_host}:8554/{camera}"
    scene, online = Scene(), None
    while True:
        if not sending(camera):
            if online is not False:
                online = False
                log.warning("%s: kamera %s tidak mengirim video", lane.stage, camera)
            time.sleep(3)
            continue
        video = cv2.VideoCapture(url, cv2.CAP_FFMPEG,
                                 [cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, 5000, cv2.CAP_PROP_READ_TIMEOUT_MSEC, 5000])
        due = 0.0
        while video.grab():
            if online is not True:
                online = True
                log.info("%s: kamera %s tersambung", lane.stage, camera)
            now = time.time()
            if now < due:
                continue
            due = now + SAMPLE_SECONDS
            ok, image = video.retrieve()
            if not ok:
                continue
            gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
            part = scene.covered(gray, now)
            if part >= COVERED:
                scale = 640 / gray.shape[1]
                sharp = cv2.Laplacian(cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA), cv2.CV_64F).var()
                lane.add(side, now, part, float(sharp), image)
        video.release()
        time.sleep(1)


def write_queue(stage: str, frames: list[dict]) -> None:
    """Ditulis lengkap dulu, baru dipindah ke antrean, supaya tidak terbaca setengah jadi."""
    name = f"{min(f['time'] for f in frames):.0f}-{uuid.uuid4().hex[:8]}"
    folder = settings.scanner_dir / "tulis" / name
    folder.mkdir(parents=True)
    rows = []
    for number, frame in enumerate(frames):
        (folder / f"{number}.jpg").write_bytes(frame["jpg"])
        rows.append({"file": f"{number}.jpg", **{k: frame[k] for k in ("side", "time", "part", "sharp")}})
    (folder / "isi.json").write_text(json.dumps({"stage": stage, "frames": rows}))
    QUEUE.mkdir(parents=True, exist_ok=True)
    folder.rename(QUEUE / name)


def spread(frames: list[dict], count: int) -> list[dict]:
    """Gambar paling tajam dari setiap bagian waktu."""
    frames = sorted(frames, key=lambda f: f["time"])
    if len(frames) <= count:
        return frames
    return [max(chunk.tolist(), key=lambda f: f["sharp"]) for chunk in np.array_split(np.array(frames, dtype=object), count)]


def best_view(frames: list[dict]) -> dict:
    """Gambar paling tajam di antara yang paling penuh terisi kontainer."""
    full = max(f["part"] for f in frames)
    return max((f for f in frames if f["part"] >= 0.85 * full), key=lambda f: f["sharp"])


def valid(number: str | None) -> bool:
    return bool(number and len(number) == 11 and number.isascii() and number[:4].isalpha() and number[:4].isupper()
                and number[4:].isdigit() and check_digit(number) == int(number[10]))


def most_common(values) -> str | None:
    found = Counter(v for v in values if v).most_common(1)
    return found[0][0] if found else None


def similar(a: str, b: str) -> bool:
    return SequenceMatcher(None, a, b).ratio() >= 0.6


def split_by_number(reads: list[dict]) -> list[tuple[str | None, float]]:
    """Kontainer yang lewat dan kapan terakhir terlihat. Truk yang rapat bisa terekam sebagai satu kejadian.

    Salah baca kadang kebetulan lolos check digit, jadi nomor baru dipercaya kalau terbaca sama di dua
    gambar. Nomor lain yang baru terbaca sekali dianggap truk berbeda tanpa nomor, supaya diisi petugas.
    """
    seen: dict[str, list[float]] = {}
    for read in reads:
        if valid(read["container_number"]):
            seen.setdefault(read["container_number"], []).append(read["time"])
    sure = {n: times for n, times in seen.items() if len(times) >= 2}
    if not sure:
        return [(None, float("inf"))]
    found = [(times[-1], n) for n, times in sure.items()]
    for number, (at, *more) in seen.items():
        among = any(times[0] <= at <= times[-1] for times in sure.values())
        if not more and not among and not any(similar(number, n) for n in sure):
            found.append((at, None))
    return [(n, t) for t, n in sorted(found, key=lambda f: f[0])]


def worth_reading(reads: list[dict], rest: list[dict]) -> dict | None:
    """Gambar berikutnya yang perlu dibaca supaya nomor yang masih ragu bisa dipastikan."""
    count = Counter(r["container_number"] for r in reads if valid(r["container_number"]))
    if not count:
        return max(rest, key=lambda f: f["sharp"], default=None)
    unsure = [r["time"] for r in reads if count.get(r["container_number"]) == 1
              and not any(similar(r["container_number"], n) for n, times in count.items() if times >= 2)]
    near = [(abs(f["time"] - t), f["file"], f) for f in rest for t in unsure if abs(f["time"] - t) <= 4]
    return min(near)[2] if near else None


class Processor:
    def __init__(self, pool, client: httpx.AsyncClient):
        self.pool, self.client = pool, client
        self.lanes = read_lanes(settings.gate_lanes)

    async def ask(self, url: str, image: bytes, data: dict | None = None) -> dict:
        response = await self.client.post(url, files={"file": ("cctv.jpg", image, "image/jpeg")}, data=data)
        response.raise_for_status()
        return response.json()

    async def account(self) -> dict:
        async with self.pool.connection() as conn:
            cursor = await conn.execute(
                """SELECT u.id, g.role_code, g.site_id, g.gate_id FROM users u
                JOIN access_grants g ON g.user_id = u.id JOIN sites s ON s.id = g.site_id AND s.enabled
                WHERE u.login_key = %s AND u.status = 'ACTIVE'""", (CCTV_LOGIN,))
            rows = await cursor.fetchall()
        if not rows:
            raise RuntimeError("Akun cctv belum ada. Jalankan migrations/008_cctv_account.sql")
        return {"id": rows[0]["id"], "grants": rows}

    async def limits(self, site_id) -> dict:
        async with self.pool.connection() as conn:
            cursor = await conn.execute(
                "SELECT rules FROM rate_versions WHERE site_id = %s AND status = 'ACTIVE'", (site_id,))
            row = await cursor.fetchone()
        return {**DEFAULT_LIMITS, **((row or {}).get("rules") or {}).get("areaLimits", {})}

    async def already_saved(self, site_id, stage: str, number: str, taken: datetime) -> bool:
        async with self.pool.connection() as conn:
            cursor = await conn.execute(
                """SELECT 1 FROM inspections WHERE site_id = %s AND stage = %s AND container_number = %s
                AND status <> 'CANCELLED' AND surveyed_at BETWEEN %s AND %s LIMIT 1""",
                (site_id, stage, number, taken - SAME_PASS, taken + SAME_PASS))
            return await cursor.fetchone() is not None

    async def process(self, folder) -> None:
        event = json.loads((folder / "isi.json").read_text())
        stage, frames = event["stage"], event["frames"]
        load = lambda frame: (folder / frame["file"]).read_bytes()
        rear = [f for f in frames if f["side"] == "REAR"]
        seconds = max((f["time"] for f in rear), default=0) - min((f["time"] for f in rear), default=0)
        reads: list[dict] = []
        views = {side: await camera_view(self.pool, self.lanes.get(stage, {}).get(side))
                 for side in {f["side"] for f in frames}}

        async def read(frame: dict) -> None:
            image = await asyncio.to_thread(prepare, load(frame), views["REAR"]["conditions"])
            answer = await self.ask(f"{settings.ocr_api_url}/scan", image)
            reads.append({**answer, "frame": frame, "time": frame["time"]})

        for frame in spread(rear, min(20, max(8, round(seconds / 2)))):
            await read(frame)

        found = any(r["container_number"] or r["iso_code"] or (r["locking_bar"] or {}).get("bars") for r in reads)
        # Tanpa kamera belakang, kendaraan yang menutup dua kamera lain tetap disimpan supaya tidak hilang
        if not found and (rear or len({f["side"] for f in frames}) < 2):
            log.info("%s: bukan kontainer, dilewati", stage)
            return
        for _ in range(EXTRA_READS):
            done = {r["frame"]["file"] for r in reads}
            if (frame := worth_reading(reads, [f for f in rear if f["file"] not in done])) is None:
                break
            await read(frame)
        reads.sort(key=lambda r: r["time"])
        log.info("%s: %d gambar dibaca, nomornya %s", stage, len(reads),
                 dict(Counter(r["container_number"] for r in reads if r["container_number"])))

        user = await self.account()
        limits = await self.limits(user["grants"][0]["site_id"])
        numbers, begin = split_by_number(reads), 0.0
        for index, (number, end) in enumerate(numbers):
            if index == len(numbers) - 1:
                end = float("inf")
            inside = lambda t: begin < t <= end
            await self.save(user, limits, stage, number, [r for r in reads if inside(r["time"])],
                            [f for f in frames if inside(f["time"])], load, views)
            begin = end

    async def save(self, user, limits, stage, number, reads, frames, load, cameras) -> None:
        site_id = user["grants"][0]["site_id"]
        # Foto belakang: yang nomornya paling jelas terbaca
        rear = max((r for r in reads if number is None or r["container_number"] == number),
                   key=lambda r: ((r["confidence"] or {}).get("id") or 0, r["frame"]["sharp"]), default=None)
        views = {} if rear is None else {"REAR": rear["frame"]}
        for side in ("LEFT", "RIGHT", "TOP"):
            if seen := [f for f in frames if f["side"] == side]:
                views[side] = best_view(seen)
        taken = datetime.fromtimestamp((views.get("REAR") or next(iter(views.values())))["time"], timezone.utc)
        if number and await self.already_saved(site_id, stage, number, taken):
            log.info("%s: %s baru saja disimpan, dilewati", stage, number)
            return

        # Tipe dan plat diutamakan dari gambar yang nomornya benar, supaya tidak tertukar dengan truk lain
        same = [r for r in reads if r["container_number"] == number] if number else []
        iso = most_common(r["iso_code"] for r in same) or most_common(r["iso_code"] for r in reads)
        plate = next(filter(None, (most_common(r["trailer_plate"] for r in group if r["plate_state"] == "read")
                                   for group in (same, reads))), None)
        iso = iso if iso and len(iso) == 4 and iso.isalnum() else None
        # Semua hasil AI dikumpulkan dulu, baru ada yang ditulis ke database
        # Yang disimpan sebagai bukti tetap gambar aslinya; olahan cuaca hanya untuk AI
        checked = {}
        for side, frame in views.items():
            image = await asyncio.to_thread(prepare, load(frame), cameras[side]["conditions"])
            checked[side] = load(frame), await self.ask(f"{settings.damage_api_url}/detect", image, {"side": side})
        captures = []
        for side, (image, damage) in checked.items():
            bars = (rear or {}).get("locking_bar") if side == "REAR" else None
            photo = await store_photo(self.pool, site_id, image)
            scale = scale_for(cameras[side], damage["image_width"], damage["image_height"])
            corners = corners_from_ai(damage.get("region"), side, damage["image_width"], damage["image_height"])
            captures.append({"side": side, "asset_id": photo["id"], "defects": to_defects(damage, iso, limits, scale, corners, side),
                             "scene_width_cm": scale, "container_corners": corners,
                             "locking_bars": to_bars(bars["bars"]) if bars else None})
        body = InspectionIn(container_number=number, iso_code=iso, stage=stage, source="Gate CCTV", taken_at=taken,
                            trailer_plate=plate and plate[:24],
                            captures=captures)
        await save_inspection(self.pool, user, body)
        log.info("%s: %s tersimpan, %d sisi, %d kerusakan", stage, number or "nomor tidak terbaca",
                 len(captures), sum(len(c["defects"]) for c in captures))


def to_defects(result: dict, iso: str | None, limits: dict, scale: float | None = None,
               corners: list | None = None, side: str = "LEFT") -> list[dict]:
    """Aturannya sama dengan convertDetectionsToDefects di src/app/scan/page.tsx. Batas skor diatur di damage-ocr."""
    width, height, defects = result["image_width"], result["image_height"], []
    for d in result["detections"]:
        kind, confidence = DAMAGE_TYPES.get(d["class_name"].lower().strip()), min(1.0, d["confidence"])
        x1, x2 = (min(max(d[k], 0), width) / width * 100 for k in ("x1", "x2"))
        y1, y2 = (min(max(d[k], 0), height) / height * 100 for k in ("y1", "y2"))
        if kind is None or x2 <= x1 or y2 <= y1:
            continue
        area = area_cm2(x2 - x1, y2 - y1, width, height, iso, scale, corners, side, x1, y1)
        defects.append({"type": kind, "severity": severity(kind, area, limits), "confidence": confidence,
                        "x": x1, "y": y1, "w": x2 - x1, "h": y2 - y1, "area_cm2": area})
    return defects


def to_bars(bars: list[dict]) -> list[dict]:
    return [{"photo_no": b["no"], "status": b["status"], "ai_status": b["status"], "curve_percent": b["lengkungan_persen"]}
            for b in sorted(bars, key=lambda b: b["bbox"][0] + b["bbox"][2])]


async def work(processor: Processor) -> None:
    attempts: Counter = Counter()
    while True:
        waiting = sorted(QUEUE.iterdir()) if QUEUE.exists() else []
        if len(waiting) > 50:
            log.warning("Antrean sudah %d kendaraan, periksa layanan AI dan database", len(waiting))
        for folder in waiting:
            try:
                await processor.process(folder)
            except (httpx.ConnectError, httpx.ConnectTimeout, psycopg.OperationalError, PoolTimeout) as exc:
                log.warning("Layanan belum bisa dihubungi, dicoba lagi: %s", type(exc).__name__)
                await asyncio.sleep(RETRY_SECONDS)
                break
            except Exception:
                attempts[folder.name] += 1
                log.exception("Gagal memeriksa %s, percobaan %d", folder.name, attempts[folder.name])
                if attempts[folder.name] < MAX_ATTEMPTS:
                    await asyncio.sleep(RETRY_SECONDS)
                    break
                FAILED.mkdir(exist_ok=True)  # disimpan untuk diperiksa orang, antrean lanjut
                folder.rename(FAILED / folder.name)
            else:
                shutil.rmtree(folder)
        await asyncio.sleep(1)


async def main() -> None:
    lanes = {Lane(stage): cameras for stage, cameras in read_lanes(settings.gate_lanes).items()}
    settings.scanner_dir.mkdir(parents=True, exist_ok=True)
    for lane, cameras in lanes.items():
        for side, camera in cameras.items():
            threading.Thread(target=watch, args=(lane, side, camera), daemon=True).start()

    async def collect():
        while True:
            (settings.scanner_dir / "hidup").touch()
            for lane in lanes:
                if frames := lane.finished(time.time()):
                    await asyncio.to_thread(write_queue, lane.stage, frames)
            await asyncio.sleep(1)

    pool = create_pool()
    await pool.open(wait=False)
    async with httpx.AsyncClient(timeout=httpx.Timeout(120, connect=5), trust_env=False) as client:
        # Salah satu berhenti berarti programnya berhenti, lalu dihidupkan lagi oleh Docker
        await asyncio.gather(collect(), work(Processor(pool, client)))


if __name__ == "__main__":
    asyncio.run(main())
