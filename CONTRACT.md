# FinVerity API contract

This contract is locked. Ask the human for approval before editing it.

The shapes below list the exact JSON fields. A bare name denotes a field, brackets denote an array, and a vertical bar separates allowed values.

## GET /health

Response

```json
{ "status": "ok" }
```

## POST /api/reconcile/demo

Returns `ReconcileResponse`.

## POST /api/reconcile

Send `multipart/form-data` with file fields `invoices_file` and `bank_file`.

Returns `ReconcileResponse`.

## POST /api/followup

JSON request

```text
{
  result_id,
  buyer_name,
  invoice_ids,
  status,
  amount_expected,
  amount_received,
  variance_amount,
  utr,
  days_overdue,
  tone: "polite" | "firm" | "msme_45day",
  language: "en" | "hinglish"
}
```

JSON response

```text
{ subject, whatsapp_text, email_text, wa_link }
```

## ReconcileResponse

```text
{
  summary: {
    total_invoiced,
    total_received,
    auto_matched_count,
    exception_count,
    unpaid_count,
    missing_invoice_count,
    amount_at_risk,
    status_breakdown: {
      MATCHED,
      LUMP_SUM_MATCHED,
      LIKELY_TDS,
      PROBABLE_MATCH_NAME_MISMATCH,
      PARTIAL_PAYMENT,
      SHORT_PAYMENT_DISPUTE,
      UNPAID_OVERDUE,
      MISSING_INVOICE
    }
  },
  results: [{
    result_id,
    status,
    confidence,
    buyer_name,
    gstin,
    invoice_ids,
    txn_id,
    utr,
    txn_date,
    narration,
    taxable_amount,
    gst_amount,
    amount_expected,
    amount_received,
    variance_amount,
    days_overdue,
    reason_short,
    explanation,
    math_breakdown: [{ label, amount }]
  }]
}
```

## Reconova AI v2 Endpoints (Additive — v1 above remains locked & supported)

- `GET /api/v2/runs` → `{ runs: [RunSummary] }`
- `POST /api/v2/runs` → Create a persisted run from `{ mode: "demo" }` (JSON) or `multipart/form-data` (`invoices_file`, `bank_file`, optional `label`). Returns `RunDetailResponse`.
- `GET /api/v2/runs/{run_id}` → `RunDetailResponse` (`run`, `summary`, `results`, `documents`)
- `GET /api/v2/runs/{run_id}/documents` → `{ documents: [DocumentRecord] }`
- `GET /api/v2/runs/{run_id}/audit` → `{ events: [AuditEvent] }`
- `POST /api/v2/results/{result_id}/review` → Body: `{ action: "APPROVE" | "REJECT" | "OVERRIDE", note, actor?, new_invoice_ids? }`. Updates `review_state` and appends an immutable `audit_events` row.
- `POST /api/v2/results/{result_id}/followup` → Generates & persists a follow-up draft (never auto-sends). Returns `{ draft_id, subject, whatsapp_text, email_text, wa_link, provider_used }`.
- `GET /api/v2/runs/{run_id}/export.csv` → Safe CSV download (formula-injection escaped) + appends an `EXPORTED` audit event.

Additional fields on v2 result items: `db_id`, `review_state` (`AUTO_APPROVED | PENDING_REVIEW | APPROVED | REJECTED | OVERRIDDEN`), `msme_45day_alert`, `solver_used` (`exact | tds | subset_exact | ortools_cpsat | fuzzy_name | unmatched`), `evidence_json`, `flags` (e.g. `DUPLICATE_UTR`, `INVALID_GSTIN`).
