# Workspace additions

PDF and image uploads are processed locally. Searchable PDFs use embedded text and table positions. For scanned inputs, install Tesseract with English language data. The Compose backend image includes that package. Upload password-protected PDFs through the new run form using **PDF options**, or send `bank_pdf_password` or `invoice_pdf_password` to the v2 multipart endpoint. Passwords are used only for parsing, and the original attachment remains encrypted. Optional `statement_from` and `statement_to` fields narrow long PDF statements to an inclusive date range.

All paths below are relative to `/api/v2`. The existing FinVerity contract remains available.

| Area | API |
| --- | --- |
| Evidence | `GET /runs/{run}/evidence/{kind}/{record}` returns the validated record plus its original source. `kind` is `invoice` or `bank_transaction`. |
| Source file | `GET /runs/{run}/documents/{document}/source` downloads the original attachment. `DELETE` revokes download and removes an unshared blob. |
| Corrections | `POST /runs/{run}/corrections` takes canonical `invoices` and `bank_transactions` arrays, creates a corrected run, and keeps the original available. |
| Import preflight | `POST /imports/preview` takes a multipart `source`, `kind`, optional saved `preset`, and optional `mapping` JSON. CSV results return source-line errors and a canonical `normalized_file` array after successful validation. |
| Import presets | `GET /imports/presets` lists saved mappings. `POST /imports/presets/{name}` saves a `kind` and a canonical-field-to-source-header `mapping`. |
| Recurring import | `POST /runs/{run}/next-period` takes a multipart `bank_file`, ISO `as_of`, and optional `invoices_file`. |
| Review queue | `GET /runs/{run}/review-queue` returns pending candidates, assignments, and second-approval state. `POST /runs/{run}/matches/{candidate}/assign` takes `revision` and `assignee`. |
| Review preview | Add `?preview=true` to the existing candidate review POST. Compare returned balances and allocations against the latest ledger before submitting the actual decision. |
| Reporting | `GET /runs/{run}/period-report` returns aging and partial-payment trends. Add `.csv` for a report that includes audit events. |
| Access | `GET /session` checks the active pilot credential and returns its actor, role and workspace. |

CSV evidence records the physical line where a record ends. JSON evidence uses the 1-based record position. A PDF page is returned only when the record ID occurs on exactly one text page. Scanned documents and other unlocated records still offer the original attachment while retained. Corrections preserve original evidence. Carry-forward records resolve their prior source through the parent run.

A period can have one direct successor. Carry-forward seals its prior ledger, copies open balances in paise, and skips previously imported UTRs or identical repeated bank records. A carry-forward amount uses an opening balance and does not infer TDS from that balance. New transactions and new invoices must fall within the new period. Pending previous-period match candidates require review before closing. Use the allocation ledger for period balances. The legacy run view still displays the imported invoice face amounts.

## Authenticated pilot setup

Set `FINVERITY_ACCESS_JSON` to an object keyed by lowercase SHA-256 digests of randomly generated bearer tokens. Each value contains `workspace`, `actor`, and `role`. Keep the bearer token itself in your secret manager and configure its digest server-side. Existing local demo data remains in the default database. Pilot workspaces use their own SQLite databases and source directories under `FINVERITY_WORKSPACE_ROOT`.

```json
{
  "<sha256-hex-digest>": {
    "workspace": "example-business",
    "actor": "reviewer-a",
    "role": "reviewer"
  }
}
```

Send the token in `Authorization: Bearer …` over HTTPS. The default local frontend uses demo mode. Contributor work is needed to add a pilot sign-in screen and connect the new workspace controls. Use a distinct actor per reviewer. Set `FINVERITY_DUAL_APPROVAL_PAISE` to the threshold for overrides that require two authenticated reviewers. The second reviewer must submit the identical allocation decision. A queued override reserves no extra cash.

Admin source removal is manual and audited. It leaves validated records and audit history available so teams can still verify prior decisions. Apply workspace-specific backup and retention settings before a real-data pilot. The endpoint does not remove external backups.
