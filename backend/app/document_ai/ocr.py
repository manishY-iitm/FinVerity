"""PDF/image text, layout block, bounding-box, and table extraction (PyMuPDF + optional Tesseract OCR).

Tool evaluation for this environment (Python 3.15, CPU-only Linux, no local Tesseract binary):
- PyMuPDF (chosen, installed): fast native digital PDF text, block bounding boxes, and table extraction (`find_tables`).
- Tesseract CLI (chosen optional fallback): auto-detected if installed for scanned PDFs/images.
- Multimodal AI vision (chosen final fallback): Gemini/OpenAI via backend/providers.py when text density is low.
- PaddleOCR / Docling (evaluated, deferred): heavy ML dependencies with limited cp315 wheel support and multi-GB downloads.
"""

from __future__ import annotations

import shutil
import subprocess
import tempfile
from dataclasses import dataclass

from ...security import MAX_PDF_PAGES

try:
    import pymupdf
except ImportError:  # pragma: no cover - optional fallback
    pymupdf = None

LOW_TEXT_CHARS_PER_PAGE = 40


@dataclass(frozen=True)
class TextBlock:
    page: int
    bbox: tuple[float, float, float, float]
    text: str


@dataclass(frozen=True)
class ExtractedTable:
    page: int
    headers: tuple[str, ...]
    rows: tuple[tuple[str, ...], ...]


@dataclass(frozen=True)
class OcrExtraction:
    text: str
    page_count: int
    method: str  # "pymupdf_text" | "tesseract_ocr" | "needs_ai_vision" | "unavailable"
    is_scanned: bool
    ocr_available: bool
    chars_per_page: float
    blocks: tuple[TextBlock, ...] = ()
    tables: tuple[ExtractedTable, ...] = ()
    error: str | None = None


def is_tesseract_available() -> bool:
    return shutil.which("tesseract") is not None


def _run_tesseract_on_image(image_bytes: bytes, suffix: str = ".png") -> str:
    """Invoke local tesseract CLI if installed; returns empty string on failure."""
    tesseract_bin = shutil.which("tesseract")
    if not tesseract_bin:
        return ""
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=True) as tmp:
            tmp.write(image_bytes)
            tmp.flush()
            proc = subprocess.run(
                [tesseract_bin, tmp.name, "stdout", "--psm", "6"],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            return proc.stdout.strip() if proc.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def _extract_tables_from_page(page, page_num: int) -> list[ExtractedTable]:
    extracted: list[ExtractedTable] = []
    if not hasattr(page, "find_tables"):
        return extracted
    try:
        finder = page.find_tables()
        for table in getattr(finder, "tables", []):
            raw_rows = table.extract() or []
            cleaned = [
                tuple(str(cell or "").strip().replace("\n", " ") for cell in row)
                for row in raw_rows
                if any(str(cell or "").strip() for cell in row)
            ]
            if len(cleaned) >= 2:
                extracted.append(
                    ExtractedTable(
                        page=page_num,
                        headers=cleaned[0],
                        rows=tuple(cleaned[1:]),
                    )
                )
    except Exception:
        # Table detection is best-effort and must never break text extraction
        return extracted
    return extracted


def extract_text_and_pages(data: bytes, suffix: str) -> OcrExtraction:
    """Extract text, layout bounding boxes, and tables from PDF or image bytes."""
    ext = suffix.lower()
    ocr_ready = is_tesseract_available()

    if ext == ".pdf":
        if pymupdf is None:
            return OcrExtraction(
                text="",
                page_count=0,
                method="unavailable",
                is_scanned=False,
                ocr_available=ocr_ready,
                chars_per_page=0.0,
                error="PyMuPDF is not installed.",
            )
        try:
            doc = pymupdf.open(stream=data, filetype="pdf")
        except Exception as exc:
            return OcrExtraction(
                text="",
                page_count=0,
                method="unavailable",
                is_scanned=False,
                ocr_available=ocr_ready,
                chars_per_page=0.0,
                error=f"Corrupt or unreadable PDF: {exc.__class__.__name__}",
            )
        try:
            page_count = doc.page_count
            if page_count > MAX_PDF_PAGES:
                raise ValueError(f"PDF exceeds maximum limit of {MAX_PDF_PAGES} pages.")

            all_blocks: list[TextBlock] = []
            all_tables: list[ExtractedTable] = []
            text_pages: list[str] = []

            for idx, page in enumerate(doc):
                page_num = idx + 1
                raw_text = page.get_text("text").strip()
                if raw_text:
                    text_pages.append(raw_text)
                for blk in page.get_text("blocks"):
                    if len(blk) >= 7 and blk[6] == 0:  # text block only
                        b_text = str(blk[4] or "").strip()
                        if b_text:
                            all_blocks.append(
                                TextBlock(
                                    page=page_num,
                                    bbox=(
                                        round(float(blk[0]), 2),
                                        round(float(blk[1]), 2),
                                        round(float(blk[2]), 2),
                                        round(float(blk[3]), 2),
                                    ),
                                    text=b_text,
                                )
                            )
                all_tables.extend(_extract_tables_from_page(page, page_num))

            combined = "\n".join(text_pages).strip()
            density = len(combined) / max(1, page_count)
            is_scanned = density < LOW_TEXT_CHARS_PER_PAGE

            if not is_scanned:
                return OcrExtraction(
                    text=combined,
                    page_count=page_count,
                    method="pymupdf_text",
                    is_scanned=False,
                    ocr_available=ocr_ready,
                    chars_per_page=round(density, 1),
                    blocks=tuple(all_blocks),
                    tables=tuple(all_tables),
                )

            if ocr_ready:
                ocr_chunks: list[str] = []
                for page in doc:
                    pix = page.get_pixmap(dpi=200)
                    chunk = _run_tesseract_on_image(pix.tobytes("png"), suffix=".png")
                    if chunk:
                        ocr_chunks.append(chunk)
                ocr_text = "\n".join(ocr_chunks).strip()
                if ocr_text:
                    return OcrExtraction(
                        text=ocr_text,
                        page_count=page_count,
                        method="tesseract_ocr",
                        is_scanned=True,
                        ocr_available=True,
                        chars_per_page=round(len(ocr_text) / max(1, page_count), 1),
                        blocks=tuple(all_blocks),
                        tables=tuple(all_tables),
                    )

            return OcrExtraction(
                text=combined,
                page_count=page_count,
                method="needs_ai_vision",
                is_scanned=True,
                ocr_available=ocr_ready,
                chars_per_page=round(density, 1),
                blocks=tuple(all_blocks),
                tables=tuple(all_tables),
            )
        finally:
            doc.close()

    if ext in {".png", ".jpg", ".jpeg", ".webp"}:
        if ocr_ready:
            ocr_text = _run_tesseract_on_image(data, suffix=ext)
            if ocr_text:
                return OcrExtraction(
                    text=ocr_text,
                    page_count=1,
                    method="tesseract_ocr",
                    is_scanned=True,
                    ocr_available=True,
                    chars_per_page=float(len(ocr_text)),
                )
        return OcrExtraction(
            text="",
            page_count=1,
            method="needs_ai_vision",
            is_scanned=True,
            ocr_available=ocr_ready,
            chars_per_page=0.0,
        )

    raise ValueError(f"OCR only supports PDF and image files, got {ext or 'unknown'}.")
