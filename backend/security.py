"""Secure upload verification, SHA-256 hashing, and sandboxed document storage."""

from __future__ import annotations

import hashlib
import os
import re
from dataclasses import dataclass
from pathlib import Path

MAX_FILE_BYTES = 5 * 1024 * 1024  # 5 MiB
MAX_PDF_PAGES = 25
_DEFAULT_STORAGE = "/tmp/finverity/storage" if os.getenv("VERCEL") else str(Path(__file__).resolve().parent / "storage")
STORAGE_ROOT = Path(os.getenv("RECONOVA_STORAGE_DIR", _DEFAULT_STORAGE)).resolve()

ALLOWED_EXTENSIONS = {
    ".json": "application/json",
    ".csv": "text/csv",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}

MAGIC_SIGNATURES: dict[str, tuple[tuple[bytes, int], ...]] = {
    ".pdf": ((b"%PDF-", 0),),
    ".png": ((b"\x89PNG\r\n\x1a\n", 0),),
    ".jpg": ((b"\xff\xd8\xff", 0),),
    ".jpeg": ((b"\xff\xd8\xff", 0),),
    ".webp": ((b"RIFF", 0), (b"WEBP", 8)),
    ".xlsx": ((b"PK\x03\x04", 0),),
}

_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


@dataclass(frozen=True)
class VerifiedUpload:
    original_name: str
    safe_name: str
    suffix: str
    mime_type: str
    byte_size: int
    sha256: str
    data: bytes


def sanitize_filename(raw_name: str | None) -> str:
    base = Path(raw_name or "upload.bin").name
    cleaned = _SAFE_NAME_RE.sub("_", base).strip("._")
    if not cleaned:
        return "upload.bin"
    return cleaned[:120]


def verify_magic_bytes(data: bytes, suffix: str) -> None:
    if not data:
        raise ValueError("Uploaded file is empty.")

    if suffix in MAGIC_SIGNATURES:
        for signature, offset in MAGIC_SIGNATURES[suffix]:
            if data[offset : offset + len(signature)] != signature:
                raise ValueError(f"File content does not match expected {suffix} format.")
        return

    if suffix in {".json", ".csv"}:
        if b"\x00" in data[:4096]:
            raise ValueError(f"Binary null bytes are not allowed in {suffix} files.")
        try:
            data.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise ValueError(f"{suffix} file must be valid UTF-8 text.") from exc


def verify_upload_bytes(filename: str | None, data: bytes) -> VerifiedUpload:
    if len(data) > MAX_FILE_BYTES:
        raise ValueError("Each upload must be at most 5 MiB.")
    safe_name = sanitize_filename(filename)
    suffix = Path(safe_name).suffix.lower()
    if suffix not in ALLOWED_EXTENSIONS:
        raise ValueError(
            "Unsupported file type. Use JSON, CSV, XLSX, PDF, PNG, JPEG, or WebP."
        )
    verify_magic_bytes(data, suffix)
    digest = hashlib.sha256(data).hexdigest()
    return VerifiedUpload(
        original_name=Path(filename or safe_name).name[:200],
        safe_name=safe_name,
        suffix=suffix,
        mime_type=ALLOWED_EXTENSIONS[suffix],
        byte_size=len(data),
        sha256=digest,
        data=data,
    )


def store_document_blob(verified: VerifiedUpload, storage_root: Path = STORAGE_ROOT) -> str:
    """Persist bytes outside the webroot keyed by SHA-256 (deduplicated)."""
    root = storage_root.resolve()
    subdir = root / verified.sha256[:2]
    subdir.mkdir(parents=True, exist_ok=True)
    target = (subdir / f"{verified.sha256}{verified.suffix}").resolve()
    if not str(target).startswith(str(root) + os.sep):
        raise ValueError("Invalid storage destination.")
    if not target.exists():
        target.write_bytes(verified.data)
    return str(target.relative_to(root))
