"""SQLAlchemy 2 ORM for Reconova AI (PostgreSQL 16 in production, SQLite fallback for local dev)."""

from __future__ import annotations

import os
import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from pathlib import Path
from threading import Lock

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    create_engine,
    event,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

DEFAULT_DB_PATH = (
    Path("/tmp/finverity/reconova.db")
    if os.getenv("VERCEL")
    else Path(__file__).resolve().parents[2] / "data" / "reconova.db"
)


def get_database_url() -> str:
    env_url = os.getenv("DATABASE_URL", "").strip()
    if env_url:
        return env_url
    DEFAULT_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{DEFAULT_DB_PATH}"


class Base(DeclarativeBase):
    pass


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _uuid_str() -> str:
    return str(uuid.uuid4())


class ReconciliationRunORM(Base):
    __tablename__ = "reconciliation_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    label: Mapped[str] = mapped_column(String(200), nullable=False)
    as_of_date: Mapped[date] = mapped_column(Date, nullable=False)
    engine_version: Mapped[str] = mapped_column(String(40), nullable=False, default="reconova-2.0")
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="COMPLETED")
    total_invoiced: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0"))
    total_received: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0"))
    amount_at_risk: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0"))
    summary_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)


class DocumentORM(Base):
    __tablename__ = "documents"
    __table_args__ = (
        UniqueConstraint("run_id", "sha256", "doc_type", name="uq_doc_run_hash_type"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    run_id: Mapped[str] = mapped_column(ForeignKey("reconciliation_runs.id", ondelete="CASCADE"), nullable=False, index=True)
    doc_type: Mapped[str] = mapped_column(String(24), nullable=False)
    original_name: Mapped[str] = mapped_column(String(220), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(120), nullable=False)
    byte_size: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(300), nullable=False)
    page_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    parse_method: Mapped[str] = mapped_column(String(24), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="PARSED")
    diagnostics_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)


class InvoiceORM(Base):
    __tablename__ = "invoices"
    __table_args__ = (
        UniqueConstraint("run_id", "invoice_id", name="uq_invoice_run_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    run_id: Mapped[str] = mapped_column(ForeignKey("reconciliation_runs.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id: Mapped[str | None] = mapped_column(ForeignKey("documents.id", ondelete="SET NULL"), nullable=True)
    invoice_id: Mapped[str] = mapped_column(String(120), nullable=False)
    buyer_name: Mapped[str] = mapped_column(String(240), nullable=False)
    buyer_name_norm: Mapped[str] = mapped_column(String(240), nullable=False)
    gstin: Mapped[str | None] = mapped_column(String(20), nullable=True)
    gstin_valid: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    invoice_date: Mapped[date] = mapped_column(Date, nullable=False)
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    taxable_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    gst_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    flags_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)


class BankTransactionORM(Base):
    __tablename__ = "bank_transactions"
    __table_args__ = (
        UniqueConstraint("run_id", "txn_id", name="uq_bank_txn_run_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    run_id: Mapped[str] = mapped_column(ForeignKey("reconciliation_runs.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id: Mapped[str | None] = mapped_column(ForeignKey("documents.id", ondelete="SET NULL"), nullable=True)
    txn_id: Mapped[str] = mapped_column(String(120), nullable=False)
    utr: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)
    txn_date: Mapped[date] = mapped_column(Date, nullable=False)
    narration: Mapped[str] = mapped_column(Text, nullable=False, default="")
    payer_name: Mapped[str | None] = mapped_column(String(240), nullable=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    credit_note_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0"))
    flags_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)


class ReconciliationResultORM(Base):
    __tablename__ = "reconciliation_results"
    __table_args__ = (
        UniqueConstraint("run_id", "result_key", name="uq_result_run_key"),
        CheckConstraint(
            "review_state IN ('AUTO_APPROVED','PENDING_REVIEW','APPROVED','REJECTED','OVERRIDDEN')",
            name="ck_review_state",
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    run_id: Mapped[str] = mapped_column(ForeignKey("reconciliation_runs.id", ondelete="CASCADE"), nullable=False, index=True)
    result_key: Mapped[str] = mapped_column(String(160), nullable=False)
    status: Mapped[str] = mapped_column(String(40), nullable=False)
    review_state: Mapped[str] = mapped_column(String(24), nullable=False, default="PENDING_REVIEW")
    confidence: Mapped[Decimal] = mapped_column(Numeric(4, 3), nullable=False)
    buyer_name: Mapped[str | None] = mapped_column(String(240), nullable=True)
    gstin: Mapped[str | None] = mapped_column(String(20), nullable=True)
    invoice_ids_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    txn_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    utr: Mapped[str | None] = mapped_column(String(120), nullable=True)
    txn_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    narration: Mapped[str | None] = mapped_column(Text, nullable=True)
    taxable_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0"))
    gst_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0"))
    amount_expected: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0"))
    amount_received: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0"))
    variance_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0"))
    days_overdue: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    msme_45day_alert: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    reason_short: Mapped[str] = mapped_column(String(300), nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    math_breakdown_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    solver_used: Mapped[str] = mapped_column(String(32), nullable=False, default="exact")
    evidence_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    flags_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)


class ResultInvoiceORM(Base):
    __tablename__ = "result_invoices"
    __table_args__ = (
        UniqueConstraint("run_id", "invoice_pk", name="uq_single_use_invoice_per_run"),
    )

    result_id: Mapped[str] = mapped_column(ForeignKey("reconciliation_results.id", ondelete="CASCADE"), primary_key=True)
    invoice_pk: Mapped[str] = mapped_column(ForeignKey("invoices.id", ondelete="CASCADE"), primary_key=True)
    run_id: Mapped[str] = mapped_column(ForeignKey("reconciliation_runs.id", ondelete="CASCADE"), nullable=False, index=True)


class FollowUpDraftORM(Base):
    __tablename__ = "followup_drafts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    result_id: Mapped[str] = mapped_column(ForeignKey("reconciliation_results.id", ondelete="CASCADE"), nullable=False, index=True)
    tone: Mapped[str] = mapped_column(String(24), nullable=False)
    language: Mapped[str] = mapped_column(String(16), nullable=False)
    subject: Mapped[str] = mapped_column(String(250), nullable=False)
    whatsapp_text: Mapped[str] = mapped_column(Text, nullable=False)
    email_text: Mapped[str] = mapped_column(Text, nullable=False)
    wa_link: Mapped[str] = mapped_column(Text, nullable=False)
    provider_used: Mapped[str] = mapped_column(String(40), nullable=False, default="template")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)


class AuditEventORM(Base):
    __tablename__ = "audit_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[str | None] = mapped_column(ForeignKey("reconciliation_runs.id", ondelete="SET NULL"), nullable=True, index=True)
    result_id: Mapped[str | None] = mapped_column(ForeignKey("reconciliation_results.id", ondelete="SET NULL"), nullable=True, index=True)
    actor: Mapped[str] = mapped_column(String(120), nullable=False)
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    before_state: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    after_state: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)


def build_engine(database_url: str | None = None):
    url = database_url or get_database_url()
    if url.startswith("sqlite:///"):
        from sqlalchemy.engine import make_url

        database = make_url(url).database
        if database and database != ":memory:" and not database.startswith("file:"):
            Path(database).parent.mkdir(parents=True, exist_ok=True)
    connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
    eng = create_engine(url, connect_args=connect_args, future=True)
    if url.startswith("sqlite"):
        @event.listens_for(eng, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()
    return eng


_workspace_lock = Lock()
_workspace_sessions = {}

_engine = None
_SessionLocal = None


def init_db(database_url: str | None = None) -> None:
    global _engine, _SessionLocal
    _engine = build_engine(database_url)
    Base.metadata.create_all(_engine)
    _SessionLocal = sessionmaker(bind=_engine, autoflush=False, expire_on_commit=False, future=True)


def get_session():
    from ..api.access import principal, workspace_root

    user = principal.get()
    if user is not None:
        directory = workspace_root() / user.workspace
        directory.mkdir(parents=True, exist_ok=True)
        with _workspace_lock:
            if directory not in _workspace_sessions:
                engine = build_engine(f"sqlite:///{directory / 'workspace.db'}")
                Base.metadata.create_all(engine)
                _workspace_sessions[directory] = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
        with _workspace_sessions[directory]() as session:
            session.info["storage_root"] = directory / "documents"
            session.info["actor"] = user.actor
            yield session
        return
    if _SessionLocal is None:
        init_db()
    assert _SessionLocal is not None
    session = _SessionLocal()
    try:
        yield session
    finally:
        session.close()


class ReconciliationLedgerORM(Base):
    """Versioned settlement snapshot, separate from backward-compatible v2 result rows."""

    __tablename__ = "reconciliation_ledgers"
    __table_args__ = (CheckConstraint("revision >= 0", name="ck_ledger_revision"),)

    run_id: Mapped[str] = mapped_column(ForeignKey("reconciliation_runs.id", ondelete="CASCADE"), primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    result_json: Mapped[dict] = mapped_column(JSON, nullable=False)


class RecurringPeriodORM(Base):
    """Link consecutive reconciliation snapshots without overwriting prior history."""

    __tablename__ = "recurring_periods"
    run_id: Mapped[str] = mapped_column(ForeignKey("reconciliation_runs.id", ondelete="CASCADE"), primary_key=True)
    parent_id: Mapped[str] = mapped_column(ForeignKey("reconciliation_runs.id"), unique=True, nullable=False)


class ImportPresetORM(Base):
    __tablename__ = "import_presets"
    name: Mapped[str] = mapped_column(String(100), primary_key=True)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    mapping: Mapped[dict] = mapped_column(JSON, nullable=False)
