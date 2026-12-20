"""Typed financial records and candidate review for existing v2 runs."""

import os
from typing import Annotated

from pydantic import BaseModel, Field

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..database.db import (
    AuditEventORM, BankTransactionORM, InvoiceORM, ReconciliationLedgerORM, ReconciliationRunORM, get_session,
)
from ..reconciliation.ledger import summarize
from ..schemas.ledger import CandidateState, InvestigationResult, LedgerModel, MatchReview, ReconciliationResult
from ..schemas.models import BankTransaction, Invoice
from .access import require_role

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


class Assignment(BaseModel):
    revision: Annotated[int, Field(ge=0)]
    assignee: Annotated[str, Field(min_length=1, max_length=120)]


def _save_revision(session, snapshot, old_revision, result, payload):
    changed = session.execute(update(ReconciliationLedgerORM).where(
        ReconciliationLedgerORM.run_id == snapshot.run_id, ReconciliationLedgerORM.revision == old_revision,
    ).values(revision=result.revision, result_json={**payload, "result": result.model_dump(mode="json")}))
    if changed.rowcount != 1:
        session.rollback()
        raise HTTPException(409, detail="Ledger revision changed. Reload it before reviewing.")


@router.get("/{run_id}/review-queue")
def review_queue(run_id: str, session: SessionDependency):
    result = _ledger(session, run_id)
    snapshot = session.get(ReconciliationLedgerORM, run_id)
    metadata = snapshot.result_json.get("review", {})
    return {"revision": result.revision, "items": [
        {"candidate": match, "assigned_to": metadata.get(match.candidate_id, {}).get("assignee"),
         "awaiting_second_approval": "first_approval" in metadata.get(match.candidate_id, {})}
        for match in result.matches if match.state == CandidateState.PENDING_REVIEW
        or "first_approval" in metadata.get(match.candidate_id, {})
    ]}


@router.post("/{run_id}/matches/{candidate_id}/assign")
def assign_review(run_id: str, candidate_id: str, payload: Assignment, session: SessionDependency):
    require_role("admin")
    result = _ledger(session, run_id)
    if result.revision != payload.revision:
        raise HTTPException(409, detail="Ledger revision changed.")
    if not any(match.candidate_id == candidate_id and match.state == CandidateState.PENDING_REVIEW
               for match in result.matches):
        raise HTTPException(404, detail="Pending match candidate not found.")
    snapshot = session.get(ReconciliationLedgerORM, run_id)
    document = dict(snapshot.result_json)
    if document.get("sealed"):
        raise HTTPException(409, detail="This period is closed because balances have been carried forward.")
    metadata = dict(document.get("review", {}))
    metadata[candidate_id] = {**metadata.get(candidate_id, {}), "assignee": payload.assignee}
    result.revision += 1
    _save_revision(session, snapshot, payload.revision, result, {**document, "review": metadata})
    session.add(AuditEventORM(run_id=run_id, actor=session.info.get("actor", "admin:local"),
                              action="LEDGER_ASSIGNED", after_state={"candidate_id": candidate_id,
                                                                     "assignee": payload.assignee}))
    session.commit()
    return {"revision": result.revision, "assignee": payload.assignee}


@router.post(
    "/{run_id}/matches/{candidate_id}/review",
    summary="Review a settlement candidate using the current ledger revision",
    responses={409: {"description": "Revision changed or candidate has already been reviewed"}},
)
def review_match(
    run_id: str, candidate_id: str, payload: MatchReview, session: SessionDependency, preview: bool = False,
) -> ReconciliationResult:
    user = require_role("admin", "reviewer")
    actor = user.actor if user else payload.actor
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

    snapshot = session.get(ReconciliationLedgerORM, run_id)
    assert snapshot is not None
    document = dict(snapshot.result_json)
    if document.get("sealed"):
        raise HTTPException(409, detail="This period is closed because balances have been carried forward.")
    metadata = dict(document.get("review", {}))
    review = dict(metadata.get(candidate_id, {}))
    if review.get("assignee") not in {None, actor} and not review.get("first_approval") and (
        user is not None and user.role != "admin"
    ):
        raise HTTPException(403, detail="This candidate is assigned to another reviewer.")
    before = candidate.model_dump(mode="json")
    candidate.state = CandidateState.REJECTED if payload.action == "REJECT" else CandidateState.APPROVED
    if payload.action == "OVERRIDE":
        candidate.proposed_allocations = payload.allocations
        if any(adjustment.kind != "CREDIT_NOTE" for adjustment in (payload.credit_notes or [])):
            raise HTTPException(422, detail="Manual adjustments can only distribute documented credit notes.")
        candidate.adjustments = payload.credit_notes or []

    run = _run(session, run_id)
    records = _records(session, run_id)
    documents = {("invoice", row.invoice_id): row.document_id for row in records.invoices}
    documents.update({("bank_transaction", row.txn_id): row.document_id for row in records.bank_transactions})
    try:
        result = summarize(records.invoices, records.bank_transactions, previous.matches, as_of=run.as_of_date,
                           documents=documents, revision=previous.revision + 1, opening=document.get('opening_paise'))
    except ValueError as exc:
        raise HTTPException(422, detail=str(exc)) from exc

    if preview:
        return result

    threshold = int(os.getenv("FINVERITY_DUAL_APPROVAL_PAISE", "0"))
    decision = candidate.model_dump(mode="json")
    amount = sum(edge.amount_paise for edge in candidate.proposed_allocations) + sum(
        adjustment.amount_paise for adjustment in candidate.adjustments
    )
    if payload.action == "OVERRIDE" and threshold > 0 and amount >= threshold:
        if user is None:
            raise HTTPException(403, detail="High-value overrides require authenticated reviewers.")
        first = review.get("first_approval")
        if first is None:
            review["first_approval"] = {"actor": actor, "decision": decision}
            metadata[candidate_id] = review
            queued = _ledger(session, run_id)
            queued.revision += 1
            _save_revision(session, snapshot, previous.revision, queued, {**document, "review": metadata})
            session.add(AuditEventORM(run_id=run_id, actor=actor, action="LEDGER_FIRST_APPROVAL",
                                      before_state=before, after_state=decision, note=payload.note))
            session.commit()
            return queued
        if first["actor"] == actor or first["decision"] != decision:
            raise HTTPException(409, detail="The identical override requires a different authenticated reviewer.")
    elif review.get("first_approval") and payload.action != "REJECT":
        raise HTTPException(409, detail="A high-value override has already been proposed for this candidate.")
    review.pop("first_approval", None)
    metadata[candidate_id] = review
    _save_revision(session, snapshot, payload.revision, result, {**document, "review": metadata})
    session.add(AuditEventORM(run_id=run_id, actor=actor, action=f"LEDGER_{payload.action}",
                              before_state=before, after_state=decision, note=payload.note))
    session.commit()
    return result
