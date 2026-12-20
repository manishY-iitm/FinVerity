"""Source evidence, document removal, and import preflight for v2 workspaces."""

import csv
import io
import json
import re
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import ValidationError
from pydantic import BaseModel, Field
from sqlalchemy import select

from ... import security
from ...document_pipeline import BANK_COLUMN_ALIASES, INVOICE_COLUMN_ALIASES, parse_verified_document
from ..database.db import AuditEventORM, DocumentORM, ImportPresetORM, ReconciliationLedgerORM
from ..schemas.models import BankTransaction, Invoice
from .access import principal, require_role
from .local_documents import parse_local_document
from .ledger_routes import SessionDependency, _records, _run

router = APIRouter(prefix="/api/v2", tags=["Workspace tools"])


@router.get("/session")
def session_info():
    user = principal.get()
    return {"workspace": user.workspace, "actor": user.actor, "role": user.role} if user else {"mode": "local"}


def _source_path(session, doc):
    root = session.info.get("storage_root", security.STORAGE_ROOT).resolve()
    target = (root / doc.storage_key).resolve()
    if not target.is_relative_to(root) or not target.is_file():
        raise HTTPException(404, detail="Source file is unavailable.")
    return target


def _document(session, run_id, document_id):
    doc = session.get(DocumentORM, document_id)
    if doc is None or doc.run_id != run_id:
        raise HTTPException(404, detail="Document not found in this run.")
    return doc


@router.get("/runs/{run_id}/documents/{document_id}/source")
def download_source(run_id: str, document_id: str, session: SessionDependency):
    doc = _document(session, run_id, document_id)
    if doc.status == "PURGED":
        raise HTTPException(410, detail="This source document has been purged.")
    return FileResponse(_source_path(session, doc), filename=doc.original_name,
                        media_type="application/octet-stream",
                        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


@router.delete("/runs/{run_id}/documents/{document_id}/source")
def purge_source(run_id: str, document_id: str, session: SessionDependency):
    require_role("admin")
    doc = _document(session, run_id, document_id)
    already_purged = doc.status == "PURGED"
    original_key = doc.storage_key
    doc.status = "PURGED"
    others = session.scalar(select(DocumentORM.id).where(
        DocumentORM.storage_key == original_key, DocumentORM.id != doc.id, DocumentORM.status != "PURGED",
    ).limit(1))
    if not already_purged:
        session.add(AuditEventORM(run_id=run_id, actor=session.info.get("actor", "admin:local"), action="SOURCE_PURGED",
                                  after_state={"document_id": document_id, "shared_blob_retained": bool(others)}))
        session.commit()
    if not others:
        try:
            _source_path(session, doc).unlink(missing_ok=True)
        except HTTPException as exc:
            if exc.status_code != 404:
                raise
        except OSError as exc:
            raise HTTPException(503, detail="Access was revoked. Retry to finish removing the stored source.") from exc
    return {"status": "purged"}


def _tabular_rows(data: bytes, suffix: str):
    text = data.decode("utf-8-sig")
    if suffix == ".json":
        records = json.loads(text)
        if isinstance(records, dict):
            records = records.get("rows", records.get("invoices", records.get("transactions", [])))
        return [(index, row) for index, row in enumerate(records, 1) if isinstance(row, dict)]
    if suffix == ".csv":
        reader = csv.DictReader(io.StringIO(text, newline=""), strict=True)
        if not reader.fieldnames or len(set(reader.fieldnames)) != len(reader.fieldnames):
            raise ValueError("CSV requires unique column headers.")
        rows = []
        for row in reader:
            if None in row or any(value is None for value in row.values()):
                raise ValueError(f"CSV record ending on line {reader.line_num} does not match its header.")
            rows.append((reader.line_num, row))
        return rows
    return []


@router.get("/runs/{run_id}/evidence/{kind}/{record_id}")
def get_source_evidence(run_id: str, kind: Literal["invoice", "bank_transaction"], record_id: str,
                        session: SessionDependency):
    _run(session, run_id)
    records = _records(session, run_id)
    is_invoice = kind == "invoice"
    candidates = records.invoices if is_invoice else records.bank_transactions
    key = "invoice_id" if is_invoice else "txn_id"
    row = next((item for item in candidates if getattr(item, key) == record_id), None)
    if row is None:
        raise HTTPException(404, detail="Record not found.")
    result = {"record": row.model_dump(mode="json"), "source": None}
    if row.document_id is None:
        snapshot = session.get(ReconciliationLedgerORM, run_id)
        metadata = snapshot.result_json if snapshot else {}
        parent = metadata.get("correction_of") or metadata.get("parent_id")
        if parent:
            try:
                result["source"] = get_source_evidence(parent, kind, record_id, session)["source"]
            except HTTPException as exc:
                if exc.status_code != 404:
                    raise
        return result
    doc = _document(session, run_id, row.document_id)
    source = {"document_id": doc.id, "name": doc.original_name, "status": doc.status,
              "page": None, "row": None, "raw": None, "download_url": None}
    result["source"] = source
    if doc.status == "PURGED":
        return result
    source["download_url"] = f"/api/v2/runs/{run_id}/documents/{doc.id}/source"
    suffix = Path(doc.storage_key).suffix
    if suffix in {".csv", ".json"}:
        aliases = (INVOICE_COLUMN_ALIASES if is_invoice else BANK_COLUMN_ALIASES)[key]
        try:
            rows = _tabular_rows(_source_path(session, doc).read_bytes(), suffix)
            matches = [(number, raw) for number, raw in rows if any(
                re.sub(r"[^a-z0-9]+", "_", str(field).strip().lower()).strip("_") in aliases
                and str(value).strip() == record_id for field, value in raw.items()
            )]
            if len(matches) == 1:
                source["row"], source["raw"] = matches[0]
        except (ValueError, csv.Error):
            pass
    elif suffix == ".pdf":
        import pymupdf

        try:
            with pymupdf.open(_source_path(session, doc)) as pdf:
                pages = [page.number + 1 for page in pdf
                         if re.search(rf"(?<![\w-]){re.escape(record_id)}(?![\w-])", page.get_text())]
                if len(pages) == 1:
                    source["page"] = pages[0]
        except (RuntimeError, ValueError):
            pass
    return result


class ImportPreset(BaseModel):
    kind: Literal["invoice", "bank_transaction"]
    mapping: dict[str, str] = Field(min_length=1, max_length=15)


@router.get("/imports/presets")
def import_presets(session: SessionDependency):
    return {"presets": [{"name": row.name, "kind": row.kind, "mapping": row.mapping}
                        for row in session.scalars(select(ImportPresetORM).order_by(ImportPresetORM.name))]}


@router.post("/imports/presets/{name}")
def save_preset(name: str, payload: ImportPreset, session: SessionDependency):
    require_role("admin", "editor")
    model = Invoice if payload.kind == "invoice" else BankTransaction
    if len(name) > 100 or any(field not in model.model_fields or not header.strip()
                              or len(header) > 150 for field, header in payload.mapping.items()):
        raise HTTPException(422, detail="Invalid preset name or field mapping.")
    session.merge(ImportPresetORM(name=name, kind=payload.kind, mapping=payload.mapping))
    session.commit()
    return {"name": name, **payload.model_dump()}


@router.post("/imports/preview")
def preview_import(kind: Annotated[Literal["invoice", "bank_transaction"], Form()],
                   source: Annotated[UploadFile, File()], session: SessionDependency,
                   mapping: Annotated[str | None, Form()] = None, preset: Annotated[str | None, Form()] = None):
    require_role("admin", "editor")
    try:
        verified = security.verify_upload_bytes(source.filename, source.file.read(security.MAX_FILE_BYTES + 1))
        adapter = Invoice if kind == "invoice" else BankTransaction
        alias_map = INVOICE_COLUMN_ALIASES if kind == "invoice" else BANK_COLUMN_ALIASES
        if verified.suffix != ".csv":
            if mapping or preset:
                raise ValueError("Custom mappings require CSV.")
            parsed = (parse_local_document(verified, adapter)
                      if verified.suffix in {".pdf", ".png", ".jpg", ".jpeg", ".webp"}
                      else parse_verified_document(verified, adapter))
            return {"columns": [], "mapping": {}, "records": [row.model_dump(mode="json") for row in parsed.rows],
                    "errors": [], "normalized_file": [row.model_dump(mode="json") for row in parsed.rows]}
        rows = _tabular_rows(verified.data, ".csv")
        if not rows:
            raise ValueError("The CSV contains headers but no records.")
        if len(rows) > 250:
            raise ValueError("Preview supports up to 250 records.")
        columns = list(rows[0][1]) if rows else []
        normalized = {re.sub(r"[^a-z0-9]+", "_", field.lower()).strip("_"): field for field in columns}
        selected = {field: next(normalized[alias] for alias in aliases if alias in normalized)
                    for field, aliases in alias_map.items() if any(alias in normalized for alias in aliases)}
        saved = session.get(ImportPresetORM, preset) if preset else None
        if preset and (saved is None or saved.kind != kind):
            raise ValueError("Preset does not exist for this record type.")
        overrides = json.loads(mapping) if mapping else {}
        if not isinstance(overrides, dict):
            raise ValueError("Mapping must be a JSON object.")
        explicit = {**(saved.mapping if saved else {}), **overrides}
        if not isinstance(explicit, dict) or any(field not in adapter.model_fields or column not in columns
                                                for field, column in explicit.items()):
            raise ValueError("Mapping keys must be canonical fields and values must be source column names.")
        selected.update(explicit)
        values, errors = [], []
        key = "invoice_id" if kind == "invoice" else "txn_id"
        first_seen = {}
        for line, row in rows:
            try:
                item = adapter.model_validate({field: row[col].strip() for field, col in selected.items()
                                               if row[col].strip()})
                row_key = getattr(item, key).casefold()
                if row_key in first_seen:
                    errors.append({"line": line, "fields": [
                        {"field": key, "message": f"Duplicate ID first seen on line {first_seen[row_key]}."},
                    ]})
                    continue
                first_seen[row_key] = line
                values.append(item.model_dump(mode="json"))
            except ValidationError as exc:
                errors.append({"line": line, "fields": [
                    {"field": ".".join(map(str, error["loc"])), "message": error["msg"]}
                    for error in exc.errors(include_input=False, include_url=False, include_context=False)
                ]})
        return {"columns": columns, "mapping": selected, "records": values, "errors": errors,
                "normalized_file": values if not errors else None}
    except (ValueError, csv.Error) as exc:
        raise HTTPException(422, detail=str(exc)) from exc
