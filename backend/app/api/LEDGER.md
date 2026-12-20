# FinVerity allocation ledger

The existing v1 and v2 response shapes remain available. Use the v2 ledger as the source for settlement and discrepancy decisions. The legacy v2 results retain the historical row-per-credit view and its review workflow. They can show unverified proposals. Legacy review actions apply to that display and do not confirm cash in the ledger. When the ledger flags a legacy proposal for review, approve it through the versioned ledger review route.

| Operation | Interface |
| --- | --- |
| Start a run with documents | `POST /api/v2/runs` with multipart `invoices_file`, `bank_file`, and optional `label` |
| Start a demo run | `POST /api/v2/runs` with JSON `{"mode":"demo"}` |
| Retrieve uploaded documents and diagnostics | `GET /api/v2/runs/{run_id}/documents` |
| Retrieve parsed invoices and bank transactions | `GET /api/v2/runs/{run_id}/records` |
| Retrieve confirmed allocations, match candidates, balances, and discrepancies | `GET /api/v2/runs/{run_id}/ledger` |
| Review a match candidate | `POST /api/v2/runs/{run_id}/matches/{candidate_id}/review` |
| Retrieve the evidence-backed investigation | `GET /api/v2/runs/{run_id}/investigation` with optional `record_id` |
| Retrieve review history | `GET /api/v2/runs/{run_id}/audit` |
| Export the ledger | `GET /api/v2/runs/{run_id}/export.csv?view=ledger` |
| OpenAPI and interactive documentation | `/openapi.json` and `/docs` |

Run creation parses the two uploads and reconciles them in one operation. The ledger is generated for new runs. Historical runs can still be retrieved through their existing routes.

## Shared types and AI integration

- `backend.app.schemas.models` supplies `Invoice` and `BankTransaction`. `BankCredit` is the existing name for the same input model. Parsed record JSON encodes money as decimal strings.
- `backend.app.schemas.ledger` supplies `MatchCandidate`, `PaymentAllocation`, `ReconciliationResult`, `Discrepancy`, and `EvidenceReference`. All ledger money is integer paise.
- For Antigravity, pass `discrepancies[]`, their linked `evidence[]`, the corresponding parsed records, and the associated balances into investigation. For narrative output, provide explanations with references to the input record and document IDs. Only cite pages if verified by the parser. Keep measured amounts and review recommendations distinct, and leave amount calculations and allocations to the engine. The existing AI modules keep their current interfaces. An adapter consuming the new ledger remains separate work.
- For the frontend, render `allocations[]` as confirmed cash and `matches[].proposed_allocations[]` as candidate details. Show payment shortfalls and credits from the two balance lists. `MISSING_INVOICE` means the credit has no assignable invoice in this run. `UNVERIFIED_TDS` and `UNVERIFIED_CREDIT_NOTE` require review. `EXCESS_PAYMENT` identifies a bank residual after confirmed cash assignment. One deposit can have both a classification and an unallocated balance. Use the balance lists for totals.

## Review and monetary rules

Send the last observed `revision` and an `action` of `APPROVE`, `REJECT`, or `OVERRIDE`. An override supplies an `allocations` array of objects with `txn_id`, `invoice_id`, and `amount_paise`. An override may also distribute a documented bank-row credit note with `credit_notes`. Each entry carries the same IDs and amount plus `kind: "CREDIT_NOTE"`. The sum cannot exceed the recorded note. A candidate with no proposed amounts requires an explicit override or rejection. Pending proposals consume no cash. Reviews commit an audit event and a new ledger revision together. HTTP 409 means reload before reviewing again.

For each bank transaction, original cash equals cash allocated plus remaining cash. For each invoice, gross equals cash allocated plus approved noncash adjustments plus the open balance. Duplicate UTRs are held for review. Duplicate source IDs are rejected. The engine checks optimal flow uniqueness within the eligible evidence graph. Multiple optima and search limits leave a candidate pending. Reference matching takes precedence. Buyer similarity and amount evidence provide fallbacks. Subset search considers up to five invoices and stops at a bounded state count. A group-level deduction stays pending until the reviewer supplies its allocation.

## Configuration

Run from the repository root with `python -m uvicorn backend.app.main:app --port 8000`. `DATABASE_URL` selects persistent database storage and defaults to local SQLite. `RECONOVA_STORAGE_DIR` selects the upload storage directory. `FINVERITY_CORS_ORIGINS` takes a comma-separated list of explicit origins and defaults to the two local Vite origins. The service logs request method, route template, status, duration, request ID, and run counts. Configuration keys and uploaded content are excluded from those logs. The existing MVP assumes a trusted local environment.

Run `python -m backend.app.reconciliation.benchmark` for deterministic synthetic fixtures and measurements. Precision and recall use exact transaction, invoice, and paise triples. False match rate is the fraction of predicted edges that disagreed with the fixture. Discrepancy accuracy uses intersection over union of code, record ID, and paise triples. Timings cover reconciliation only. The synthetic fixtures are scenario-based and their results should be interpreted within that scope.

See [captured API responses](../../../shared/demo_data/ledger_api_example.json) for a synthetic multipart run.
