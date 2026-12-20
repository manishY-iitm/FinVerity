"""Typed financial records and candidate review for existing v2 runs."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..database.db import (
    AuditEventORM, BankTransactionORM, InvoiceORM, ReconciliationLedgerORM, ReconciliationRunORM, get_session,
)
from ..reconciliation.ledger import summarize
from ..schemas.ledger import CandidateState, InvestigationResult, LedgerModel, MatchReview, ReconciliationResult
from ..schemas.models import BankTransaction, Invoice

router = APIRouter(prefix="/api/v2/runs", tags=["Allocation ledger"])
SessionDependency = Annotated[Session, Depends(get_session)]


class ParsedInvoice(Invoice):
    document_id: str | None
    flags: list[str]


class ParsedBankTransaction(BankTransaction):
    document_id: str | None
    flags: list[str]


class ParsedRecords(LedgerModel):
    invoices: list[ParsedInvoice]
    bank_transactions: list[ParsedBankTransaction]


def _run(session: Session, run_id: str) -> ReconciliationRunORM:
    run = session.get(ReconciliationRunORM, run_id)
    if run is None:
        raise HTTPException(404, detail="Reconciliation run not found.")
    return run


def _records(session: Session, run_id: str) -> ParsedRecords:
    snapshot = session.get(ReconciliationLedgerORM, run_id)
    if snapshot is not None and "records" in snapshot.result_json:
        return ParsedRecords.model_validate(snapshot.result_json["records"])
    invoices = session.scalars(select(InvoiceORM).where(InvoiceORM.run_id == run_id).order_by(InvoiceORM.invoice_id))
    transactions = session.scalars(
        select(BankTransactionORM).where(BankTransactionORM.run_id == run_id).order_by(BankTransactionORM.txn_id)
    )
    return ParsedRecords(
        invoices=[ParsedInvoice.model_validate(_record(row, Invoice)) for row in invoices],
        bank_transactions=[ParsedBankTransaction.model_validate(_record(row, BankTransaction)) for row in transactions],
    )


def _record(row, model):
    return {**{name: getattr(row, name) for name in model.model_fields},
            "document_id": row.document_id, "flags": row.flags_json}


def _ledger(session: Session, run_id: str) -> ReconciliationResult:
    snapshot = session.get(ReconciliationLedgerORM, run_id)
    if snapshot is None:
        _run(session, run_id)
        raise HTTPException(404, detail="No allocation ledger was stored for this historical run. Create a new run.")
    return ReconciliationResult.model_validate(snapshot.result_json.get("result", snapshot.result_json))


@router.get("/{run_id}/records", summary="Retrieve parsed invoices and bank credit records")
def get_records(run_id: str, session: SessionDependency) -> ParsedRecords:
    _run(session, run_id)
    return _records(session, run_id)


@router.get("/{run_id}/ledger", summary="Retrieve match candidates, verified balances, and evidence")
def get_ledger(run_id: str, session: SessionDependency) -> ReconciliationResult:
    return _ledger(session, run_id)


@router.get("/{run_id}/investigation", summary="Retrieve deterministic investigation facts for the run")
def get_investigation(
    run_id: str, session: SessionDependency,
    record_id: Annotated[str | None, Query(max_length=120)] = None,
) -> InvestigationResult:
    ledger = _ledger(session, run_id)
    requires_review = {"AMBIGUOUS_MATCH", "UNVERIFIED_TDS", "UNVERIFIED_CREDIT_NOTE", "REVIEW_REQUIRED"}
    items = [
        item for item in ledger.discrepancies
        if record_id is None or record_id == item.record_id or any(ref.record_id == record_id for ref in item.evidence)
    ]
    return InvestigationResult(revision=ledger.revision,
                               recorded_discrepancies=[item for item in items if item.code not in requires_review],
                               items_requiring_review=[item for item in items if item.code in requires_review])


@router.post(
    "/{run_id}/matches/{candidate_id}/review",
    summary="Review a settlement candidate using the current ledger revision",
    responses={409: {"description": "Revision changed or candidate has already been reviewed"}},
)
def review_match(
    run_id: str, candidate_id: str, payload: MatchReview, session: SessionDependency,
) -> ReconciliationResult:
    previous = _ledger(session, run_id)
    if previous.revision != payload.revision:
        raise HTTPException(409, detail="Ledger revision changed. Reload it before reviewing.")
    candidate = next((match for match in previous.matches if match.candidate_id == candidate_id), None)
    if candidate is None:
        raise HTTPException(404, detail="Match candidate not found.")
    if candidate.state == CandidateState.REJECTED or candidate.state == CandidateState.APPROVED:
        raise HTTPException(409, detail="Match candidate has already been reviewed.")
    if payload.action != "OVERRIDE" and (payload.allocations is not None or payload.credit_notes is not None):
        raise HTTPException(422, detail="Use OVERRIDE to specify allocation or credit note amounts.")
    if payload.action == "APPROVE" and not candidate.proposed_allocations:
        raise HTTPException(422, detail="This candidate requires explicit allocation amounts via OVERRIDE.")
    if payload.action == "OVERRIDE" and not payload.allocations:
        raise HTTPException(422, detail="Provide positive paise allocations when overriding a candidate.")

    before = candidate.model_dump(mode="json")
    candidate.state = CandidateState.REJECTED if payload.action == "REJECT" else CandidateState.APPROVED
    if payload.action == "OVERRIDE":
        candidate.proposed_allocations = payload.allocations
        if any(adjustment.kind != "CREDIT_NOTE" for adjustment in (payload.credit_notes or [])):
            raise HTTPException(422, detail="Manual adjustments can only distribute documented credit notes.")
        candidate.adjustments = payload.credit_notes or []

    run = _run(session, run_id)
    records = _records(session, run_id)
    documents = {
        "invoice": next((row.document_id for row in records.invoices if row.document_id), None),
        "bank_transaction": next((row.document_id for row in records.bank_transactions if row.document_id), None),
    }
    try:
        result = summarize(records.invoices, records.bank_transactions, previous.matches, as_of=run.as_of_date,
                           documents=documents, revision=previous.revision + 1)
    except ValueError as exc:
        raise HTTPException(422, detail=str(exc)) from exc

    snapshot = session.get(ReconciliationLedgerORM, run_id)
    assert snapshot is not None
    document = {**snapshot.result_json, "result": result.model_dump(mode="json")}
    changed = session.execute(update(ReconciliationLedgerORM).where(
        ReconciliationLedgerORM.run_id == run_id, ReconciliationLedgerORM.revision == payload.revision,
    ).values(revision=result.revision, result_json=document))
    if changed.rowcount != 1:
        session.rollback()
        raise HTTPException(409, detail="Ledger revision changed. Reload it before reviewing.")
    session.add(AuditEventORM(run_id=run_id, actor=payload.actor, action=f"LEDGER_{payload.action}",
                              before_state=before, after_state=candidate.model_dump(mode="json"), note=payload.note))
    session.commit()
    return result
