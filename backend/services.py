"""Service layer for Reconova AI v2 persisted runs, human review actions, audit logs, and CSV export."""

from __future__ import annotations

import csv
import io
import logging
import json
from datetime import date
from decimal import Decimal
from typing import Literal

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from .db import (
    AuditEventORM,
    BankTransactionORM,
    DocumentORM,
    FollowUpDraftORM,
    InvoiceORM,
    ReconciliationLedgerORM,
    ReconciliationResultORM,
    ReconciliationRunORM,
    ResultInvoiceORM,
    RecurringPeriodORM,
)
from .app.reconciliation.allocation import AT_RISK
from .app.reconciliation.ledger import index_records, paise, reconcile_ledger
from .app.schemas.ledger import ReconciliationResult
from .document_pipeline import ParsedDocumentResult
from .fuzzy import normalize_name
from .llm_service import generate_followup
from .matcher import AUTO_MATCHED, reconcile
from .models import BankCredit, FollowupRequest, Invoice, ReconcileResult, Status
from . import security
from .security import VerifiedUpload, store_document_blob
from .validators import (
    detect_credit_flags,
    detect_duplicate_utrs,
    detect_invoice_flags,
    is_valid_gstin,
)

ENGINE_VERSION = "finverity-2.1"
logger = logging.getLogger("uvicorn.error.finverity.reconciliation")
_CSV_FORMULA_PREFIX = ("=", "+", "-", "@", "\t", "\r")


def _d(val: float | int | Decimal) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.01"))


def _escape_csv(value: object) -> str:
    if value is None:
        return ""
    text = str(value)
    if isinstance(value, str) and text.startswith(_CSV_FORMULA_PREFIX):
        return f"'{text}"
    return text


def _infer_solver(item: ReconcileResult) -> str:
    if item.status == Status.MATCHED:
        return "exact"
    if item.status == Status.LIKELY_TDS:
        return "tds"
    if item.status == Status.LUMP_SUM_MATCHED:
        return "ortools_cpsat" if len(item.invoice_ids) > 5 else "subset_exact"
    if item.status == Status.PROBABLE_MATCH_NAME_MISMATCH:
        return "fuzzy_name"
    return "unmatched"


def _default_review_state(item: ReconcileResult) -> str:
    if item.status in AUTO_MATCHED and item.confidence >= 0.90:
        return "AUTO_APPROVED"
    return "PENDING_REVIEW"


def persist_reconciliation_run(
    session: Session,
    *,
    label: str,
    as_of_date: date,
    invoices: list[Invoice],
    credits: list[BankCredit],
    invoice_doc: tuple[VerifiedUpload, ParsedDocumentResult] | None = None,
    bank_doc: tuple[VerifiedUpload, ParsedDocumentResult] | None = None,
    actor: str = "system:reconciler",
    opening: dict[str, int] | None = None,
    parent_id: str | None = None,
    skipped_transactions: list[str] | None = None,
    correction_of: str | None = None,
) -> ReconciliationRunORM:
    actor = session.info.get("actor", actor)
    invoice_index, bank_index = index_records(invoices, credits)
    total_invoiced = sum((inv.taxable_amount + inv.gst_amount for inv in invoices), Decimal(0))
    total_received = sum((txn.amount for txn in credits), Decimal(0))
    if max(total_invoiced, total_received) >= Decimal("1000000000000"):
        raise ValueError("Run monetary totals exceed the storage limit.")
    response = reconcile(invoices, credits, as_of=as_of_date)
    dup_utrs = detect_duplicate_utrs(credits)
    amount_at_risk = sum((
        sum((invoice_index[iid].taxable_amount + invoice_index[iid].gst_amount for iid in row.invoice_ids), Decimal(0))
        - (bank_index[row.txn_id].amount if row.txn_id else Decimal(0))
        for row in response.results if row.status in AT_RISK
    ), Decimal(0))

    run = ReconciliationRunORM(
        label=label[:200],
        as_of_date=as_of_date,
        engine_version=ENGINE_VERSION,
        status="COMPLETED",
        total_invoiced=total_invoiced,
        total_received=total_received,
        amount_at_risk=amount_at_risk,
        summary_json=response.summary.model_dump(mode="json"),
    )
    session.add(run)
    session.flush()

    if parent_id is not None:
        session.add(RecurringPeriodORM(run_id=run.id, parent_id=parent_id))
        session.flush()

    inv_doc_id = None
    bank_doc_id = None

    for doc_type, bundle in (("INVOICE_FILE", invoice_doc), ("BANK_STATEMENT", bank_doc)):
        if bundle is None:
            continue
        verified, parsed = bundle
        root = session.info.get("storage_root", security.STORAGE_ROOT)
        storage_key = f"{run.id}/{store_document_blob(verified, root / run.id)}"
        doc_row = DocumentORM(
            run_id=run.id,
            doc_type=doc_type,
            original_name=verified.original_name,
            mime_type=verified.mime_type,
            byte_size=verified.byte_size,
            sha256=verified.sha256,
            storage_key=storage_key,
            page_count=parsed.page_count,
            parse_method=parsed.parse_method,
            status="PARSED",
            diagnostics_json=parsed.diagnostics or {},
        )
        session.add(doc_row)
        session.flush()
        if doc_type == "INVOICE_FILE":
            inv_doc_id = doc_row.id
        else:
            bank_doc_id = doc_row.id
        session.add(
            AuditEventORM(
                run_id=run.id,
                actor=actor,
                action="UPLOADED",
                after_state={
                    "doc_type": doc_type,
                    "original_name": verified.original_name,
                    "sha256": verified.sha256,
                    "parse_method": parsed.parse_method,
                },
            )
        )

    invoice_pk_by_id: dict[str, str] = {}
    invoice_flags_by_id: dict[str, list[str]] = {}
    for inv in invoices:
        flags = detect_invoice_flags(inv)
        invoice_flags_by_id[inv.invoice_id] = flags
        orm_inv = InvoiceORM(
            run_id=run.id,
            document_id=None if inv.invoice_id in (opening or {}) else inv_doc_id,
            invoice_id=inv.invoice_id,
            buyer_name=inv.buyer_name,
            buyer_name_norm=normalize_name(inv.buyer_name),
            gstin=inv.gstin,
            gstin_valid=is_valid_gstin(inv.gstin),
            invoice_date=inv.invoice_date,
            due_date=inv.due_date,
            taxable_amount=_d(inv.taxable_amount),
            gst_amount=_d(inv.gst_amount),
            flags_json=flags,
        )
        session.add(orm_inv)
        session.flush()
        invoice_pk_by_id[inv.invoice_id] = orm_inv.id

    credit_flags_by_id: dict[str, list[str]] = {}
    for credit in credits:
        flags = detect_credit_flags(credit, dup_utrs)
        credit_flags_by_id[credit.txn_id] = flags
        session.add(
            BankTransactionORM(
                run_id=run.id,
                document_id=bank_doc_id,
                txn_id=credit.txn_id,
                utr=credit.utr,
                txn_date=credit.txn_date,
                narration=credit.narration,
                payer_name=credit.payer_name,
                amount=_d(credit.amount),
                credit_note_amount=_d(credit.credit_note_amount),
                flags_json=flags,
            )
        )

    ledger = reconcile_ledger(invoices, credits, as_of=as_of_date,
                              documents={"invoice": inv_doc_id, "bank_transaction": bank_doc_id,
                                         **{("invoice", iid): None for iid in (opening or {})}}, opening=opening)
    # Keep exact decimal source data beside the integer ledger for review replay.
    records = {
        "invoices": [{**inv.model_dump(mode="json"), "document_id": None if inv.invoice_id in (opening or {}) else inv_doc_id,
                      "flags": invoice_flags_by_id[inv.invoice_id]} for inv in invoices],
        "bank_transactions": [{**txn.model_dump(mode="json"), "document_id": bank_doc_id,
                               "flags": credit_flags_by_id[txn.txn_id]} for txn in credits],
    }
    session.add(ReconciliationLedgerORM(run_id=run.id, revision=ledger.revision,
                                        result_json={"result": ledger.model_dump(mode="json"), "records": records,
                                                     "opening_paise": opening or {}, "parent_id": parent_id,
                                                     "skipped_transactions": skipped_transactions or [],
                                                     "correction_of": correction_of}))
    confirmed = {}
    for payment in ledger.allocations:
        confirmed.setdefault(payment.txn_id, {})[payment.invoice_id] = payment.amount_paise

    for item in response.results:
        item_flags: list[str] = []
        for iid in item.invoice_ids:
            item_flags.extend(invoice_flags_by_id.get(iid, []))
        if item.txn_id:
            item_flags.extend(credit_flags_by_id.get(item.txn_id, []))
        if item.days_overdue > 45:
            item_flags.append("MSME_45DAY_OVERDUE")
        unique_flags = sorted(set(item_flags))

        verified = confirmed.get(item.txn_id, {})
        if item.txn_id and item.invoice_ids and (
            set(verified) != set(item.invoice_ids) or sum(verified.values()) != paise(bank_index[item.txn_id].amount)
        ):
            unique_flags = sorted({*unique_flags, "LEDGER_REVIEW_REQUIRED"})
        taxable = sum((invoice_index[iid].taxable_amount for iid in item.invoice_ids), Decimal(0))
        gst = sum((invoice_index[iid].gst_amount for iid in item.invoice_ids), Decimal(0))
        received = bank_index[item.txn_id].amount if item.txn_id else Decimal(0)
        solver_used = _infer_solver(item)
        review_state = "PENDING_REVIEW" if set(unique_flags) & {"DUPLICATE_UTR", "INVALID_GSTIN", "LEDGER_REVIEW_REQUIRED"} else _default_review_state(item)

        orm_res = ReconciliationResultORM(
            run_id=run.id,
            result_key=item.result_id,
            status=item.status.value,
            review_state=review_state,
            confidence=Decimal(str(round(item.confidence, 3))),
            buyer_name=item.buyer_name,
            gstin=item.gstin,
            invoice_ids_json=item.invoice_ids,
            txn_id=item.txn_id,
            utr=item.utr,
            txn_date=item.txn_date,
            narration=item.narration,
            taxable_amount=taxable,
            gst_amount=gst,
            amount_expected=taxable + gst,
            amount_received=received,
            variance_amount=taxable + gst - received,
            days_overdue=item.days_overdue,
            msme_45day_alert=item.days_overdue > 45,
            reason_short=item.reason_short,
            explanation=item.explanation,
            math_breakdown_json=[m.model_dump() for m in item.math_breakdown],
            solver_used=solver_used,
            evidence_json={
                "invoice_ids": item.invoice_ids,
                "txn_id": item.txn_id,
                "utr": item.utr,
                "narration": item.narration,
                "solver": solver_used,
                "flags": unique_flags,
            },
            flags_json=unique_flags,
        )
        session.add(orm_res)
        session.flush()

        for iid in item.invoice_ids:
            if iid in invoice_pk_by_id:
                session.add(
                    ResultInvoiceORM(
                        result_id=orm_res.id,
                        invoice_pk=invoice_pk_by_id[iid],
                        run_id=run.id,
                    )
                )

    session.add(
        AuditEventORM(
            run_id=run.id,
            actor=actor,
            action="MATCHED",
            after_state={
                "label": run.label,
                "result_count": len(response.results),
                "auto_matched_count": response.summary.auto_matched_count,
                "exception_count": response.summary.exception_count,
                "engine_version": ENGINE_VERSION,
            },
            note=f"Completed deterministic reconciliation across {len(invoices)} invoices and {len(credits)} credits.",
        )
    )
    if correction_of:
        session.add(AuditEventORM(run_id=run.id, actor=actor, action="CORRECTED_RERUN",
                                  after_state={"source_run_id": correction_of}))
    session.commit()
    session.refresh(run)
    logger.info(json.dumps({"event": "reconciliation.completed", "run_id": run.id,
                            "invoice_count": len(invoices), "transaction_count": len(credits),
                            "allocation_count": len(ledger.allocations), "discrepancy_count": len(ledger.discrepancies)}))
    return run


def serialize_run_summary(run: ReconciliationRunORM) -> dict:
    return {
        "run_id": run.id,
        "label": run.label,
        "as_of_date": run.as_of_date.isoformat(),
        "engine_version": run.engine_version,
        "status": run.status,
        "summary": run.summary_json,
        "created_at": run.created_at.isoformat(),
    }


def serialize_document(doc: DocumentORM) -> dict:
    return {
        "id": doc.id,
        "run_id": doc.run_id,
        "doc_type": doc.doc_type,
        "original_name": doc.original_name,
        "mime_type": doc.mime_type,
        "byte_size": doc.byte_size,
        "sha256": doc.sha256,
        "page_count": doc.page_count,
        "parse_method": doc.parse_method,
        "status": doc.status,
        "diagnostics": doc.diagnostics_json,
        "created_at": doc.created_at.isoformat(),
    }


def serialize_result(row: ReconciliationResultORM) -> dict:
    return {
        "db_id": row.id,
        "result_id": row.result_key,
        "status": row.status,
        "review_state": row.review_state,
        "confidence": float(row.confidence),
        "buyer_name": row.buyer_name,
        "gstin": row.gstin,
        "invoice_ids": row.invoice_ids_json,
        "txn_id": row.txn_id,
        "utr": row.utr,
        "txn_date": row.txn_date.isoformat() if row.txn_date else None,
        "narration": row.narration,
        "taxable_amount": float(row.taxable_amount),
        "gst_amount": float(row.gst_amount),
        "amount_expected": float(row.amount_expected),
        "amount_received": float(row.amount_received),
        "variance_amount": float(row.variance_amount),
        "days_overdue": row.days_overdue,
        "msme_45day_alert": row.msme_45day_alert,
        "reason_short": row.reason_short,
        "explanation": row.explanation,
        "math_breakdown": row.math_breakdown_json,
        "solver_used": row.solver_used,
        "evidence_json": row.evidence_json,
        "flags": row.flags_json,
    }


def serialize_audit_event(ev: AuditEventORM) -> dict:
    return {
        "id": ev.id,
        "run_id": ev.run_id,
        "result_id": ev.result_id,
        "actor": ev.actor,
        "action": ev.action,
        "before_state": ev.before_state,
        "after_state": ev.after_state,
        "note": ev.note,
        "created_at": ev.created_at.isoformat(),
    }


def apply_human_review(
    session: Session,
    *,
    result_db_id: str,
    action: Literal["APPROVE", "REJECT", "OVERRIDE"],
    note: str,
    actor: str = "reviewer:local",
    new_invoice_ids: list[str] | None = None,
) -> ReconciliationResultORM:
    actor = session.info.get("actor", actor)
    row = session.get(ReconciliationResultORM, result_db_id)
    if row is None:
        raise LookupError("Reconciliation result not found.")

    ledger_exists = session.get(ReconciliationLedgerORM, row.run_id) is not None
    if ledger_exists and (
        (action == "APPROVE" and "LEDGER_REVIEW_REQUIRED" in row.flags_json)
        or (action == "OVERRIDE" and new_invoice_ids is not None and new_invoice_ids != row.invoice_ids_json)
    ):
        raise ValueError("Review this allocation in the versioned run ledger.")
    before = {
        "review_state": row.review_state,
        "invoice_ids": row.invoice_ids_json,
    }
    state_map = {
        "APPROVE": "APPROVED",
        "REJECT": "REJECTED",
        "OVERRIDE": "OVERRIDDEN",
    }
    row.review_state = state_map[action]
    if action == "OVERRIDE" and new_invoice_ids is not None:
        row.invoice_ids_json = [s.strip() for s in new_invoice_ids if s.strip()]

    after = {
        "review_state": row.review_state,
        "invoice_ids": row.invoice_ids_json,
    }
    session.add(
        AuditEventORM(
            run_id=row.run_id,
            result_id=row.id,
            actor=(actor or "reviewer:local").strip()[:120],
            action=f"{action}D" if action != "OVERRIDE" else "OVERRIDDEN",
            before_state=before,
            after_state=after,
            note=note.strip()[:1000] if note else None,
        )
    )
    session.commit()
    session.refresh(row)
    return row


def create_persisted_followup(
    session: Session,
    *,
    result_db_id: str,
    tone: Literal["polite", "firm", "msme_45day"],
    language: Literal["en", "hinglish"],
    actor: str = "reviewer:local",
) -> FollowUpDraftORM:
    actor = session.info.get("actor", actor)
    row = session.get(ReconciliationResultORM, result_db_id)
    if row is None:
        raise LookupError("Reconciliation result not found.")

    req = FollowupRequest(
        result_id=row.result_key,
        buyer_name=row.buyer_name,
        invoice_ids=row.invoice_ids_json,
        status=Status(row.status),
        amount_expected=float(row.amount_expected),
        amount_received=float(row.amount_received),
        variance_amount=float(row.variance_amount),
        utr=row.utr,
        days_overdue=row.days_overdue,
        tone=tone,
        language=language,
    )
    generated = generate_followup(req)
    draft = FollowUpDraftORM(
        result_id=row.id,
        tone=tone,
        language=language,
        subject=generated.subject,
        whatsapp_text=generated.whatsapp_text,
        email_text=generated.email_text,
        wa_link=generated.wa_link,
        provider_used="template_or_ai",
    )
    session.add(draft)
    session.flush()
    session.add(
        AuditEventORM(
            run_id=row.run_id,
            result_id=row.id,
            actor=actor,
            action="DRAFT_CREATED",
            after_state={"draft_id": draft.id, "tone": tone, "language": language},
            note="Draft saved for human review (never sent automatically).",
        )
    )
    session.commit()
    session.refresh(draft)
    return draft


def export_run_csv(session: Session, run_id: str, actor: str = "reviewer:local") -> tuple[str, str]:
    actor = session.info.get("actor", actor)
    run = session.get(ReconciliationRunORM, run_id)
    if run is None:
        raise LookupError("Reconciliation run not found.")

    rows = list(
        session.scalars(
            select(ReconciliationResultORM).where(ReconciliationResultORM.run_id == run_id)
        )
    )
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Result ID",
            "Status",
            "Review State",
            "Solver",
            "Confidence",
            "Buyer Name",
            "GSTIN",
            "Invoice IDs",
            "UTR",
            "Txn Date",
            "Expected (INR)",
            "Received (INR)",
            "Variance (INR)",
            "Days Overdue",
            "MSME 45d+ Alert",
            "Flags",
            "Reason",
        ]
    )
    for row in rows:
        writer.writerow(
            [
                _escape_csv(row.result_key),
                _escape_csv(row.status),
                _escape_csv(row.review_state),
                _escape_csv(row.solver_used),
                f"{float(row.confidence):.3f}",
                _escape_csv(row.buyer_name or ""),
                _escape_csv(row.gstin or ""),
                _escape_csv("; ".join(row.invoice_ids_json)),
                _escape_csv(row.utr or ""),
                row.txn_date.isoformat() if row.txn_date else "",
                f"{float(row.amount_expected):.2f}",
                f"{float(row.amount_received):.2f}",
                f"{float(row.variance_amount):.2f}",
                row.days_overdue,
                "YES" if row.msme_45day_alert else "NO",
                _escape_csv("; ".join(row.flags_json)),
                _escape_csv(row.reason_short),
            ]
        )

    session.add(
        AuditEventORM(
            run_id=run.id,
            actor=actor,
            action="EXPORTED",
            after_state={"row_count": len(rows)},
        )
    )
    session.commit()
    filename = f"reconova-run-{run.id[:8]}.csv"
    return filename, buf.getvalue()


def list_runs(session: Session, limit: int = 30) -> list[ReconciliationRunORM]:
    return list(
        session.scalars(
            select(ReconciliationRunORM).order_by(desc(ReconciliationRunORM.created_at)).limit(limit)
        )
    )


def list_audit_events(session: Session, run_id: str) -> list[AuditEventORM]:
    return list(
        session.scalars(
            select(AuditEventORM)
            .where(AuditEventORM.run_id == run_id)
            .order_by(desc(AuditEventORM.id))
        )
    )


def export_ledger_csv(session: Session, run_id: str, ledger: ReconciliationResult) -> str:
    """Export edges, open balances and evidence IDs in one normalized report."""
    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(["Record Type", "Record ID", "Invoice ID", "Original Paise", "Cash Paise",
                     "Adjustment Paise", "Remaining Paise", "Discrepancy Code", "Evidence Record IDs"])
    for allocation in ledger.allocations:
        writer.writerow(["ALLOCATION", _escape_csv(allocation.txn_id), _escape_csv(allocation.invoice_id),
                         "", allocation.amount_paise, "", "", "", ""])
    for kind, balances in (("INVOICE", ledger.invoices), ("TRANSACTION", ledger.transactions)):
        for row in balances:
            writer.writerow([kind, _escape_csv(row.record_id), "", row.original_paise, row.cash_allocated_paise,
                             row.adjustment_paise, row.remaining_paise, "", ""])
    for item in ledger.discrepancies:
        writer.writerow(["DISCREPANCY", _escape_csv(item.record_id), "", "", "", "", item.amount_paise,
                         item.code, _escape_csv("; ".join(ref.record_id for ref in item.evidence))])
    session.add(AuditEventORM(run_id=run_id, actor=session.info.get("actor", "reviewer:local"), action="EXPORTED",
                              after_state={"view": "ledger", "revision": ledger.revision}))
    session.commit()
    return stream.getvalue()
