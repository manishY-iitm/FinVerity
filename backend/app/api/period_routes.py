"""Recurring imports, immutable corrections, and cross-period reporting."""

from collections import defaultdict
from datetime import date
import csv
import io
from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError

from ...services import persist_reconciliation_run
from ..database.db import AuditEventORM, ReconciliationLedgerORM, RecurringPeriodORM
from ..schemas.models import BankTransaction, Invoice
from .access import require_role
from .ledger_routes import SessionDependency, _ledger, _records, _run, _save_revision
from .v2_routes import _read_and_parse

router = APIRouter(prefix="/api/v2/runs", tags=["Reconciliation periods"])


def _history(session, run_id):
    history = [run_id]
    while parent := session.get(RecurringPeriodORM, run_id):
        run_id = parent.parent_id
        history.append(run_id)
    return history


def _bank_key(row):
    if row.utr:
        return ("utr", row.utr.strip().casefold())
    # Preserve independent lookalike credits by requiring the same imported transaction ID.
    return ("row", row.txn_id.casefold(), row.txn_date, row.amount,
            row.narration.strip().casefold(), (row.payer_name or "").strip().casefold())


@router.post("/{run_id}/next-period")
def next_period(run_id: str, session: SessionDependency, bank_file: Annotated[UploadFile, File()],
                as_of: Annotated[date, Form()], invoices_file: Annotated[UploadFile | None, File()] = None):
    require_role("admin", "editor")
    previous = _run(session, run_id)
    ledger = _ledger(session, run_id)
    if as_of <= previous.as_of_date:
        raise HTTPException(422, detail="The next period must end after the previous period.")
    if any(match.state == "PENDING_REVIEW" for match in ledger.matches):
        raise HTTPException(409, detail="Resolve the previous period's pending matches before carrying balances forward.")
    bank_doc, bank = _read_and_parse(bank_file, BankTransaction)
    known = {_bank_key(row) for ancestor in _history(session, run_id)
             for row in _records(session, ancestor).bank_transactions}
    skipped = [row.txn_id for row in bank.rows if _bank_key(row) in known]
    credits = [row for row in bank.rows if _bank_key(row) not in known]
    if any(not previous.as_of_date < row.txn_date <= as_of for row in credits):
        raise HTTPException(422, detail="New credits must fall inside the next period.")
    opening = {row.record_id: row.remaining_paise for row in ledger.invoices if row.remaining_paise}
    prior_invoices = [row for row in _records(session, run_id).invoices if row.invoice_id in opening]
    invoice_bundle = _read_and_parse(invoices_file, Invoice) if invoices_file else None
    new_invoices = invoice_bundle[1].rows if invoice_bundle else []
    if any(not previous.as_of_date < row.invoice_date <= as_of for row in new_invoices):
        raise HTTPException(422, detail="New invoices must fall inside the next period.")
    # New invoices retain their file; carried rows keep a parent-run reference in period metadata.
    snapshot = session.get(ReconciliationLedgerORM, run_id)
    if snapshot.result_json.get("sealed"):
        raise HTTPException(409, detail="A later period was already created from this run.")
    revision = ledger.revision
    ledger.revision += 1
    _save_revision(session, snapshot, revision, ledger, {**snapshot.result_json, "sealed": True})
    session.add(AuditEventORM(run_id=run_id, actor=session.info.get("actor", "editor:local"),
                              action="PERIOD_CLOSED", after_state={"closing_revision": ledger.revision}))
    try:
        run = persist_reconciliation_run(session, label=f"Period ending {as_of}", as_of_date=as_of,
                                         invoices=prior_invoices + new_invoices, credits=credits,
                                         invoice_doc=invoice_bundle, bank_doc=(bank_doc, bank),
                                         opening=opening, parent_id=run_id, skipped_transactions=skipped)
    except IntegrityError as exc:
        session.rollback()
        raise HTTPException(409, detail="A later period was already created from this run.") from exc
    except ValueError as exc:
        raise HTTPException(422, detail=str(exc)) from exc
    return {"run_id": run.id, "parent_id": run_id, "opening_balances_paise": opening,
            "skipped_transactions": skipped, "ledger": _ledger(session, run.id)}


class Corrections(BaseModel):
    invoices: list[Invoice] = Field(max_length=250)
    bank_transactions: list[BankTransaction] = Field(max_length=250)


@router.post("/{run_id}/corrections")
def corrected_run(run_id: str, records: Corrections, session: SessionDependency):
    require_role("admin", "editor")
    original = _run(session, run_id)
    snapshot = session.get(ReconciliationLedgerORM, run_id)
    if session.get(RecurringPeriodORM, run_id) or (snapshot and snapshot.result_json.get("sealed")):
        raise HTTPException(409, detail="Carry-forward corrections require a new period-specific review.")
    try:
        run = persist_reconciliation_run(session, label=f"Correction of {original.label}", as_of_date=original.as_of_date,
                                         invoices=records.invoices, credits=records.bank_transactions, correction_of=run_id)
    except ValueError as exc:
        raise HTTPException(422, detail=str(exc)) from exc
    return {"run_id": run.id, "source_run_id": run_id, "ledger": _ledger(session, run.id)}


@router.get("/{run_id}/period-report")
def period_report(run_id: str, session: SessionDependency):
    run = _run(session, run_id)
    records = {row.invoice_id: row for row in _records(session, run_id).invoices}
    ledger = _ledger(session, run_id)
    aging = dict.fromkeys(("not_due", "1_30", "31_60", "61_90", "90_plus"), 0)
    for row in ledger.invoices:
        days = (run.as_of_date - records[row.record_id].due_date).days
        bucket = "not_due" if days <= 0 else "1_30" if days <= 30 else "31_60" if days <= 60 else "61_90" if days <= 90 else "90_plus"
        aging[bucket] += row.remaining_paise
    periods = []
    for previous in reversed(_history(session, run_id)):
        snapshot = _ledger(session, previous)
        invoices = {row.invoice_id: row for row in _records(session, previous).invoices}
        buyers = defaultdict(int)
        for item in snapshot.discrepancies:
            if item.code == "PARTIAL_PAYMENT":
                buyers[invoices[item.record_id].buyer_name] += item.amount_paise
        periods.append({"run_id": previous, "as_of": _run(session, previous).as_of_date,
                        "short_payment_paise_by_buyer": dict(sorted(buyers.items()))})
    return {"aging_paise": aging, "periods": periods}


@router.get("/{run_id}/period-report.csv")
def export_period_report(run_id: str, session: SessionDependency):
    from ...services import _escape_csv, list_audit_events

    report = period_report(run_id, session)
    stream = io.StringIO()
    writer = csv.writer(stream)
    writer.writerow(["Type", "Period", "Category", "Amount Paise", "Actor", "Timestamp"])
    for bucket, amount in report["aging_paise"].items():
        writer.writerow(["AGING", run_id, bucket, amount, "", ""])
    for period in report["periods"]:
        for buyer, amount in period["short_payment_paise_by_buyer"].items():
            writer.writerow(["PARTIAL", period["as_of"], _escape_csv(buyer), amount, "", ""])
        for event in list_audit_events(session, period["run_id"]):
            writer.writerow(["AUDIT", period["as_of"], _escape_csv(event.action), "",
                             _escape_csv(event.actor), event.created_at.isoformat()])
    session.add(AuditEventORM(run_id=run_id, actor=session.info.get("actor", "reviewer:local"),
                              action="PERIOD_REPORT_EXPORTED"))
    session.commit()
    return Response(stream.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="finverity-period-report.csv"'})
