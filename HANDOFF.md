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

- [x] Built complete FinVerity frontend in `frontend/` (React 18 + Vite 6 + TypeScript + Tailwind CSS v4 + `lucide-react` + `recharts`) using `VITE_API_URL=http://localhost:8000` (see `frontend/.env.example`). Start with `cd frontend && npm run dev` (port 5173).
- [x] Clean light-mode fintech UI with `en-IN` rupee formatting (`₹12,45,000`), `tabular-nums`, sticky header with Live/Offline backend badge (`GET /health` with auto-poll & click-to-retry), **Load Demo Batch** (`POST /api/reconcile/demo`), and **Upload Files** drag-and-drop modal (`POST /api/reconcile` with `invoices_file` + `bank_file`, accepting JSON/CSV/PDF/PNG/JPEG/WebP).
- [x] 4 KPI cards (Total Invoiced, Auto-Matched incl. TDS breakdown, Amount at Risk, Unpaid / Missing), interactive `recharts` status breakdown horizontal bar chart synced with clickable status filter pills, `45d+ MSME Alert` filter pill, search bar, and CSV-injection-safe **Export CSV** button.
- [x] Sortable reconciliation ledger table with color-coded badges for all 8 statuses, `45d+ MSME Alert` badge when `days_overdue > 45`, null-safe handling (`buyer_name: null`, null bank fields), and `variance_amount` sign aligned to `expected - received`.
- [x] Right-side Proof Drawer with `math_breakdown` table, plain-English explanation, copyable UTR/bank narration, and Follow-Up Generator (`polite | firm | msme_45day`, `en | hinglish`, `POST /api/followup`, Copy button, safe-URL **Open in WhatsApp** button).
- [x] Verified clean `npm run build` (`tsc --noEmit && vite build`, 0 errors) and Indian rupee formatting output. Graceful offline/empty/loading/error states work cleanly when FastAPI isn't running.

## BLOCKERS / CONTRACT REQUESTS
