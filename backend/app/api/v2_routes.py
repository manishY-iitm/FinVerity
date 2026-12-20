"""Reconova AI v2 FastAPI router: persisted runs, document provenance, human review, audit log."""

from __future__ import annotations

from datetime import date, datetime
from pathlib import Path
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field, ValidationError
from starlette.concurrency import run_in_threadpool
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database.db import DocumentORM, ReconciliationResultORM, ReconciliationRunORM, get_session
from ...document_pipeline import parse_verified_document
from ..schemas.models import BankCredit, Invoice
from ...security import MAX_FILE_BYTES, verify_upload_bytes
from .access import require_role
from .ledger_routes import _ledger
from .local_documents import parse_local_document
from ...services import (
    apply_human_review,
    create_persisted_followup,
    export_run_csv,
    list_audit_events,
    list_runs,
    persist_reconciliation_run,
    serialize_audit_event,
    serialize_document,
    serialize_result,
    serialize_run_summary,
)

router = APIRouter(prefix="/api/v2", tags=["Reconova AI v2"])

DEMO_DIR = Path(__file__).resolve().parents[3] / "shared" / "demo_data"
DEMO_DATE = date(2026, 12, 20)


class ReviewPayload(BaseModel):
    action: Literal["APPROVE", "REJECT", "OVERRIDE"]
    note: str = Field(default="", max_length=1000)
    actor: str = Field(default="reviewer:local", max_length=120)
    new_invoice_ids: list[str] | None = Field(default=None, max_length=100)


class FollowUpV2Payload(BaseModel):
    tone: Literal["polite", "firm", "msme_45day"]
    language: Literal["en", "hinglish"]
    actor: str = Field(default="reviewer:local", max_length=120)


def _read_and_parse(upload: UploadFile, model, *, password=None, start=None, end=None):
    data = upload.file.read(MAX_FILE_BYTES + 1)
    try:
        verified = verify_upload_bytes(upload.filename, data)
        if verified.suffix in {".pdf", ".png", ".jpg", ".jpeg", ".webp"}:
            return verified, parse_local_document(verified, model, password=password, start=start, end=end)
        parsed = parse_verified_document(verified, model)
        return verified, parsed
    except ValidationError as exc:
        error = exc.errors(include_input=False, include_url=False, include_context=False)[0]
        location = ".".join(map(str, error["loc"])) or "file"
        raise HTTPException(422, detail=f"{model.__name__} {location}: {error['msg']}") from exc
    except ValueError as exc:
        status_code = 413 if "5 MiB" in str(exc) else 422
        raise HTTPException(status_code, detail=str(exc)) from exc


def _build_run_detail(session: Session, run: ReconciliationRunORM) -> dict:
    docs = list(session.scalars(select(DocumentORM).where(DocumentORM.run_id == run.id)))
    results = list(
        session.scalars(
            select(ReconciliationResultORM).where(ReconciliationResultORM.run_id == run.id)
        )
    )
    return {
        "run": serialize_run_summary(run),
        "summary": run.summary_json,
        "documents": [serialize_document(doc) for doc in docs],
        "results": [serialize_result(res) for res in results],
    }


@router.get("/runs")
def get_runs(session: Annotated[Session, Depends(get_session)]):
    runs = list_runs(session)
    return {"runs": [serialize_run_summary(r) for r in runs]}


@router.post("/runs/demo")
def create_demo_run(session: Annotated[Session, Depends(get_session)]):
    require_role("admin", "editor")
    inv_bytes = (DEMO_DIR / "invoices.json").read_bytes()
    bank_bytes = (DEMO_DIR / "bank_statement.csv").read_bytes()

    inv_verified = verify_upload_bytes("invoices.json", inv_bytes)
    bank_verified = verify_upload_bytes("bank_statement.csv", bank_bytes)
    inv_parsed = parse_verified_document(inv_verified, Invoice)
    bank_parsed = parse_verified_document(bank_verified, BankCredit)

    run = persist_reconciliation_run(
        session,
        label="Synthetic MSME Demo Batch",
        as_of_date=DEMO_DATE,
        invoices=inv_parsed.rows,  # type: ignore[arg-type]
        credits=bank_parsed.rows,  # type: ignore[arg-type]
        invoice_doc=(inv_verified, inv_parsed),
        bank_doc=(bank_verified, bank_parsed),
    )
    return _build_run_detail(session, run)


@router.post(
    "/runs",
    summary="Create a run from two uploaded documents or the synthetic demo",
    openapi_extra={"requestBody": {"required": True, "content": {"application/json": {
        "schema": {"type": "object", "required": ["mode"], "properties": {"mode": {"const": "demo"}}}
    }}}},
)
async def create_run(
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    invoices_file: Annotated[UploadFile | None, File()] = None,
    bank_file: Annotated[UploadFile | None, File()] = None,
    label: Annotated[str | None, Form()] = None,
    bank_pdf_password: Annotated[str | None, Form()] = None,
    invoice_pdf_password: Annotated[str | None, Form()] = None,
    statement_from: Annotated[date | None, Form()] = None,
    statement_to: Annotated[date | None, Form()] = None,
):
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() == "application/json":
        try:
            payload = await request.json()
        except ValueError as exc:
            raise HTTPException(422, detail="Invalid JSON run request.") from exc
        if payload != {"mode": "demo"}:
            raise HTTPException(422, detail='Expected {"mode": "demo"}.')
        return await run_in_threadpool(create_demo_run, session)
    if invoices_file is None or bank_file is None:
        raise HTTPException(422, detail="Both invoices_file and bank_file are required.")
    return await run_in_threadpool(_create_upload_run, invoices_file, bank_file, session, label,
                                   bank_pdf_password, invoice_pdf_password, statement_from, statement_to)


def _create_upload_run(
    invoices_file: Annotated[UploadFile, File()],
    bank_file: Annotated[UploadFile, File()],
    session: Annotated[Session, Depends(get_session)],
    label: str | None = None,
    bank_pdf_password: str | None = None,
    invoice_pdf_password: str | None = None,
    statement_from: date | None = None,
    statement_to: date | None = None,
):
    require_role("admin", "editor")
    inv_verified, inv_parsed = _read_and_parse(invoices_file, Invoice, password=invoice_pdf_password)
    bank_verified, bank_parsed = _read_and_parse(bank_file, BankCredit, password=bank_pdf_password,
                                               start=statement_from, end=statement_to)
    run_label = (label or f"{inv_verified.safe_name} + {bank_verified.safe_name}")[:200]

    try:
        run = persist_reconciliation_run(
            session,
            label=run_label,
            as_of_date=datetime.now(ZoneInfo("Asia/Kolkata")).date(),
            invoices=inv_parsed.rows,  # type: ignore[arg-type]
            credits=bank_parsed.rows,  # type: ignore[arg-type]
            invoice_doc=(inv_verified, inv_parsed),
            bank_doc=(bank_verified, bank_parsed),
        )
    except ValueError as exc:
        raise HTTPException(422, detail=str(exc)) from exc
    return _build_run_detail(session, run)


@router.get("/runs/{run_id}")
def get_run(run_id: str, session: Annotated[Session, Depends(get_session)]):
    run = session.get(ReconciliationRunORM, run_id)
    if run is None:
        raise HTTPException(404, detail="Reconciliation run not found.")
    return _build_run_detail(session, run)


@router.get("/runs/{run_id}/documents")
def get_run_documents(run_id: str, session: Annotated[Session, Depends(get_session)]):
    if session.get(ReconciliationRunORM, run_id) is None:
        raise HTTPException(404, detail="Reconciliation run not found.")
    docs = list(session.scalars(select(DocumentORM).where(DocumentORM.run_id == run_id)))
    return {"documents": [serialize_document(doc) for doc in docs]}


@router.get("/runs/{run_id}/audit")
def get_run_audit(run_id: str, session: Annotated[Session, Depends(get_session)]):
    if session.get(ReconciliationRunORM, run_id) is None:
        raise HTTPException(404, detail="Reconciliation run not found.")
    events = list_audit_events(session, run_id)
    return {"events": [serialize_audit_event(ev) for ev in events]}


@router.post("/results/{result_id}/review")
def review_result(
    result_id: str,
    payload: ReviewPayload,
    session: Annotated[Session, Depends(get_session)],
):
    require_role("admin", "reviewer")
    try:
        updated = apply_human_review(
            session,
            result_db_id=result_id,
            action=payload.action,
            note=payload.note,
            actor=payload.actor,
            new_invoice_ids=payload.new_invoice_ids,
        )
    except LookupError as exc:
        raise HTTPException(404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, detail=str(exc)) from exc
    return {"result": serialize_result(updated)}


@router.post("/results/{result_id}/followup")
def followup_for_result(
    result_id: str,
    payload: FollowUpV2Payload,
    session: Annotated[Session, Depends(get_session)],
):
    try:
        draft = create_persisted_followup(
            session,
            result_db_id=result_id,
            tone=payload.tone,
            language=payload.language,
            actor=payload.actor,
        )
    except LookupError as exc:
        raise HTTPException(404, detail=str(exc)) from exc
    return {
        "draft_id": draft.id,
        "subject": draft.subject,
        "whatsapp_text": draft.whatsapp_text,
        "email_text": draft.email_text,
        "wa_link": draft.wa_link,
        "provider_used": draft.provider_used,
    }


@router.get("/runs/{run_id}/export.csv")
def export_run(run_id: str, session: Annotated[Session, Depends(get_session)],
               view: Literal["legacy", "ledger"] = "legacy"):
    if view == "ledger":
        from ...services import export_ledger_csv

        return Response(content=export_ledger_csv(session, run_id, _ledger(session, run_id)),
                        media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="finverity-ledger-{run_id}.csv"'})
    try:
        filename, csv_content = export_run_csv(session, run_id)
    except LookupError as exc:
        raise HTTPException(404, detail=str(exc)) from exc
    return Response(
        content=csv_content,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
