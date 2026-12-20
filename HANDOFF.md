# FinVerity handoff

## Codex (Backend)

- [x] All four endpoints follow CONTRACT.md. Start from the repo root with `python -m uvicorn backend.main:app --port 8000` after installing `backend/requirements.txt`. CORS allows localhost and 127.0.0.1 on port 5173.
- [x] Demo uses December 20, 2026 and covers all eight statuses across 12 invoices, 10 bank credits, and 11 result rows. Totals are ₹6,02,390 invoiced, ₹4,97,160 received, and ₹1,26,530 at risk. Six results are auto-matched, including likely TDS. Five need review.
- [x] Uploads use `invoices_file` and `bank_file`. JSON arrays and headed CSV files use the fields shown in the demo fixtures. PDF, PNG, JPEG, and WebP require a configured Gemini or OpenAI key. Each file is capped at 5 MiB and 250 rows. Upload aging uses the current date in India.
- [x] For Antigravity, money is returned in numeric rupees. `variance_amount` is gross invoice total minus bank receipt, including explained deductions. Use `math_breakdown` to show credit notes, TDS, and the unexplained balance. `UNPAID_OVERDUE` also represents open invoices that are still within terms. Use `days_overdue` to distinguish them. Missing invoices can have `buyer_name: null`, and rows without bank credits use null bank fields.
- [x] The matcher uses each row once. Partial payments through 75% of invoice value are classified as partial when no allowed TDS rate explains the difference. Larger underpayments go to short-payment review. Lump-sum searches consider two to five invoices and leave buyer pools above 20 eligible invoices for review. Set `credit_note_amount` on the bank row when the note is known.
- [x] Follow-up templates work without keys for both languages and all three tones. The WhatsApp link contains the URL-encoded draft so the user can choose the recipient.
- [x] Nine tests passed under unittest, including in-process HTTP smoke tests for the demo, upload, and follow-up routes. Live provider calls were unverified. This environment blocked local port binding and PyPI access, and pytest was unavailable in its offline cache. With dev dependencies installed, run `python -m pytest backend/tests -q`.

## Antigravity (Frontend)

- [ ]

## BLOCKERS / CONTRACT REQUESTS
