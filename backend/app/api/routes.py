import csv
import io
from datetime import date, datetime
from pathlib import Path
from typing import Annotated, TypeVar
from zoneinfo import ZoneInfo

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel, TypeAdapter, ValidationError

from ...llm_service import MEDIA_TYPES, generate_followup
from ...security import verify_upload_bytes
from .local_documents import parse_local_document
from ..reconciliation.matcher import reconcile
from ..schemas.models import BankCredit, FollowupRequest, FollowupResponse, HealthResponse, Invoice, ReconcileResponse

DEMO_DIR = Path(__file__).resolve().parents[3] / "shared" / "demo_data"
DEMO_DATE = date(2026, 12, 20)
MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_ROWS = 250
T = TypeVar("T", bound=BaseModel)

router = APIRouter()


def csv_rows(data: bytes, model: type[T]) -> list[dict]:
    reader = csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline=""), strict=True)
    headers = reader.fieldnames or []
    required = {name for name, field in model.model_fields.items() if field.is_required()}
    if not required.issubset(headers) or len(set(headers)) != len(headers):
        raise ValueError(f"CSV requires unique column names and these fields: {', '.join(sorted(required))}.")
    rows = []
    for row in reader:
        if None in row or any(value is None for value in row.values()):
            raise ValueError(f"CSV row {reader.line_num} does not match the header.")
        rows.append({key: value.strip() for key, value in row.items() if value.strip()})
        if len(rows) > MAX_ROWS:
            raise ValueError(f"Each upload supports at most {MAX_ROWS} rows.")
    return rows


def parse_rows(data: bytes, suffix: str, model: type[T]) -> list[T]:
    adapter = TypeAdapter(list[model])
    if suffix in MEDIA_TYPES:
        rows = parse_local_document(verify_upload_bytes(f"upload{suffix}", data), model).rows
    elif suffix == ".json":
        rows = adapter.validate_json(data.removeprefix(b"\xef\xbb\xbf"))
    elif suffix == ".csv":
        rows = adapter.validate_python(csv_rows(data, model))
    else:
        raise HTTPException(415, detail="Use JSON, CSV, PDF, PNG, JPEG or WebP files.")
    if len(rows) > MAX_ROWS:
        raise ValueError(f"Each upload supports at most {MAX_ROWS} rows.")
    return rows


def read_upload(upload: UploadFile, model: type[T]) -> list[T]:
    data = upload.file.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(413, detail="Each upload must be at most 5 MiB.")
    try:
        return parse_rows(data, Path(upload.filename or "").suffix.lower(), model)
    except ValidationError as exc:
        error = exc.errors(include_input=False, include_url=False, include_context=False)[0]
        location = ".".join(map(str, error["loc"])) or "file"
        raise HTTPException(422, detail=f"{model.__name__} {location}: {error['msg']}") from exc
    except (ValueError, csv.Error) as exc:
        raise HTTPException(422, detail=str(exc)) from exc


@router.get("/health")
def health() -> HealthResponse:
    return HealthResponse(status="ok")


@router.post("/api/reconcile/demo")
def reconcile_demo() -> ReconcileResponse:
    invoices = parse_rows((DEMO_DIR / "invoices.json").read_bytes(), ".json", Invoice)
    credits = parse_rows((DEMO_DIR / "bank_statement.csv").read_bytes(), ".csv", BankCredit)
    return reconcile(invoices, credits, as_of=DEMO_DATE)


@router.post("/api/reconcile")
def reconcile_upload(
    invoices_file: Annotated[UploadFile, File()],
    bank_file: Annotated[UploadFile, File()],
) -> ReconcileResponse:
    invoices = read_upload(invoices_file, Invoice)
    credits = read_upload(bank_file, BankCredit)
    try:
        return reconcile(invoices, credits, as_of=datetime.now(ZoneInfo("Asia/Kolkata")).date())
    except ValueError as exc:
        raise HTTPException(422, detail=str(exc)) from exc


@router.post("/api/followup")
def followup(request: FollowupRequest) -> FollowupResponse:
    return generate_followup(request)
