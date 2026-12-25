"""Pemeriksaan file kiriman. Jenis file ditentukan dari isinya, bukan dari nama atau pengakuan browser."""
import re
import unicodedata
import zipfile
from io import BytesIO
from pathlib import PurePosixPath

from PIL import Image, ImageOps

MAX_BYTES = 15 * 1024 * 1024
IMAGE_TYPES = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
IMAGE_SUFFIX = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}
OFFICE = {
    ".docx": ("word/document.xml",
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    ".xlsx": ("xl/workbook.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    ".pptx": ("ppt/presentation.xml",
              "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
}
TEXT = {".txt": "text/plain", ".csv": "text/csv"}


class BadFile(ValueError):
    """File ditolak. Pesannya aman ditampilkan."""


def check_image(data: bytes) -> tuple[Image.Image, str]:
    """Buka gambar tanpa membaca seluruh pikselnya dulu, supaya gambar raksasa ditolak lebih awal."""
    try:
        image = Image.open(BytesIO(data), formats=list(IMAGE_TYPES))
        width, height = image.size
        if max(width, height) > 12000 or width * height > 40_000_000:
            raise BadFile("Dimensi gambar terlalu besar")
        return image, image.format
    except BadFile:
        raise
    except Exception as exc:
        raise BadFile("Gambar tidak valid") from exc


def clean_image(data: bytes) -> tuple[bytes, str, str, int, int]:
    """Simpan ulang gambarnya: lokasi GPS, data kamera, dan isi titipan di dalam file ikut terbuang."""
    image, kind = check_image(data)
    try:
        image = ImageOps.exif_transpose(image)
        has_alpha = image.mode in ("RGBA", "LA", "PA") or "transparency" in image.info
        image = image.convert("RGBA" if has_alpha and kind != "JPEG" else "RGB")
        output = BytesIO()
        image.save(output, kind, **({} if kind == "PNG" else {"quality": 90}))
    except Exception as exc:
        raise BadFile("Gambar tidak valid") from exc
    return output.getvalue(), IMAGE_TYPES[kind], IMAGE_SUFFIX[kind], image.width, image.height


def document_type(data: bytes, suffix: str) -> str:
    if suffix == ".pdf" and data.startswith(b"%PDF-"):
        return "application/pdf"
    if suffix in OFFICE:
        inside, media_type = OFFICE[suffix]
        try:
            names = {name.lower() for name in zipfile.ZipFile(BytesIO(data)).namelist()}
        except (zipfile.BadZipFile, ValueError, NotImplementedError, RuntimeError):
            names = set()
        if any("vbaproject" in name for name in names):
            raise BadFile("Dokumen berisi macro tidak diterima")
        if inside in names and "[content_types].xml" in names:
            return media_type
    if suffix in TEXT and b"\x00" not in data:
        try:
            data.decode("utf-8")
            return TEXT[suffix]
        except UnicodeDecodeError:
            pass
    raise BadFile("Jenis file tidak diterima, atau isinya tidak cocok dengan namanya")


def clean_name(name: str | None) -> str:
    """Nama untuk ditampilkan dan diunduh saja. Di disk, file disimpan dengan nama acak."""
    name = (name or "").replace("\\", "/").rsplit("/", 1)[-1]
    # Buang karakter kendali, termasuk pembalik arah tulisan yang bisa menyamarkan akhiran file
    name = "".join(c for c in unicodedata.normalize("NFC", name) if unicodedata.category(c)[0] != "C")
    name = re.sub(r'[<>:"/\\|?*]', "_", name).strip(" .")
    path = PurePosixPath(name or "file")
    return f"{path.stem[:100]}{path.suffix[:10]}"


def read_attachment(data: bytes, name: str | None) -> dict:
    if not data:
        raise BadFile("File kosong")
    name = clean_name(name)
    suffix = PurePosixPath(name).suffix.lower()
    if suffix in (".jpg", ".jpeg", ".png", ".webp"):
        data, media_type, right_suffix, width, height = clean_image(data)
        return {"data": data, "media_type": media_type, "width": width, "height": height,
                "name": f"{PurePosixPath(name).stem}{right_suffix}"}
    return {"data": data, "media_type": document_type(data, suffix), "name": name,
            "width": None, "height": None}
