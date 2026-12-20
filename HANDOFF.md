# FinVerity handoff

## Codex (Backend)

- [x] All four endpoints follow CONTRACT.md. Start from the repo root with `python -m uvicorn backend.app.main:app --port 8000` after installing `backend/requirements.txt`. CORS allows localhost and 127.0.0.1 on port 5173.
- [x] Demo uses December 20, 2026 and covers all eight statuses across 12 invoices, 10 bank credits, and 11 result rows. Totals are ₹6,02,390 invoiced, ₹4,97,160 received, and ₹1,26,530 at risk. Six results are auto-matched, including likely TDS. Five need review.
- [x] Uploads use `invoices_file` and `bank_file`. JSON arrays and headed CSV files use the fields shown in the demo fixtures. PDF, PNG, JPEG, and WebP require a configured Gemini or OpenAI key. Each file is capped at 5 MiB and 250 rows. Upload aging uses the current date in India.
- [x] For Antigravity, money is returned in numeric rupees. `variance_amount` is gross invoice total minus bank receipt, including explained deductions. Use `math_breakdown` to show credit notes, TDS, and the unexplained balance. `UNPAID_OVERDUE` also represents open invoices that are still within terms. Use `days_overdue` to distinguish them. Missing invoices can have `buyer_name: null`, and rows without bank credits use null bank fields.
- [x] The matcher uses each row once. Partial payments through 75% of invoice value are classified as partial when no allowed TDS rate explains the difference. Larger underpayments go to short-payment review. Lump-sum searches consider two to five invoices for pools of up to 20 eligible invoices. The existing v2 CP-SAT fallback handles larger pools. Set `credit_note_amount` on the bank row when the note is known.
- [x] Follow-up templates work without keys for both languages and all three tones. The WhatsApp link contains the URL-encoded draft so the user can choose the recipient.
- [x] Nine tests passed under unittest, including in-process HTTP smoke tests for the demo, upload, and follow-up routes. Live provider calls were unverified. This environment blocked local port binding and PyPI access, and pytest was unavailable in its offline cache. With dev dependencies installed, run `python -m pytest backend/tests -q`.

- [x] Moved API routes, persistence, schemas, and the existing matching passes into `backend/app/`. The legacy `backend.main:app` entry point still loads the same application. Existing database and upload storage paths are preserved. Graph matching is deferred. Pytest passed 30 tests and 13 subtests using in-process HTTP.


### Allocation ledger and integration

- [x] Added integer-paise allocations and balances, four matching cardinalities, explicit-reference matching, fuzzy buyer evidence, subset-sum search, and graph flow with an ambiguity check. Duplicate UTRs and unresolved alternatives are held. Pending cash and deductions do not affect confirmed balances.
- [x] New v2 runs persist a versioned ledger with parsed records, discrepancies and source document references. Candidate reviews enforce invoice and bank capacity, audit the decision, and reject stale revisions. Existing v1 endpoints and legacy v2 response shapes remain available.
- [x] For Antigravity, use `backend/app/schemas/ledger.py` and the v2 `investigation` response. The report separates recorded discrepancies from items requiring review and includes source record and document IDs. Existing agent functions remain available. The ledger report is deterministic, and an AI narrative adapter for the new schema can use these inputs.
- [x] For the frontend contributor, [API and schema notes](backend/app/api/LEDGER.md) and [captured synthetic API responses](shared/demo_data/ledger_api_example.json) cover records, allocations, evidence, and review. Use the versioned ledger review route to confirm or override real allocations.
- [x] The reproducible benchmark (`python -m backend.app.reconciliation.benchmark`) used seeds 0–9, 45 groups per batch, and 500 known allocations. This run measured advanced precision/recall 100%/100%, false match rate 0%, discrepancy Jaccard 100%, and median 3.45 ms per batch. The exact-amount baseline measured 33.3%/10%, 66.7%, 12.5%, and 0.21 ms. These measurements use synthetic fixtures only.


### Workspace upgrades

- [x] Added source download and source lookup by invoice or bank record. Verified CSV/JSON locations and unique PDF page matches are returned alongside extracted data. Corrections create a new run linked to its source. Admin source removal is audited.
- [x] Added recurring periods with exact opening balances, repeat-credit filtering, and sealed prior ledgers. Period reporting shows aging, buyer-level partial payment trends, and review history.
- [x] Added CSV import previews, row errors and reusable workspace mapping presets. Added assignment queues, review previews, and optional two-person approval for high-value overrides.
- [x] Added optional bearer authentication and isolated data stores for pilot workspaces. See [workspace integration](backend/app/api/WORKSPACE.md).
- [x] Added local Compose, a root README, and GitHub Actions for tests, PostgreSQL API smoke and a Chromium screenshot. Local verification passed 49 backend tests and 25 subtests. This sandbox blocks local port binding and container execution.

### Offline PDF uploads

- [x] Reconciliation uploads and preflight parse PDF and image documents locally. The upload form accepts document passwords and optional statement date ranges. Unreadable scanned pages produce a local OCR message. The Docker backend installs Tesseract.
- [x] Verified all six invoices in the reported sample PDF. The user's original bank statement is password-protected, so credit parsing was verified on an encrypted synthetic statement instead.


### Website QA and synthetic upload

- [x] Added a [synthetic QA batch](shared/demo_data/qa/README.md) and an integration test for upload, saved runs, amount conservation, evidence, TDS review, follow-up drafts, audit and CSV export.
- [x] Fixed dropped PDF password and statement date options in the app's upload handler, false positive credits from negative PDF values, duplicate IDs in import previews, and a stale ledger/investigation response race.
- [x] Local checks passed 59 backend tests and 25 subtests, 8 frontend tests, lint and build. The expanded browser smoke script covers encrypted PDFs, all nine workspace routes, three viewport widths and theme switching. It still needs a live browser run. The local browser and loopback listeners are unavailable in this sandbox.

## Antigravity (Frontend)

- [x] Built complete FinVerity frontend in `frontend/` (React 18 + Vite 6 + TypeScript + Tailwind CSS v4 + `lucide-react` + `recharts`) using `VITE_API_URL=http://localhost:8000` (see `frontend/.env.example`). Start with `cd frontend && npm run dev` (port 5173).
- [x] Clean light-mode fintech UI with `en-IN` rupee formatting (`₹12,45,000`), `tabular-nums`, sticky header with Live/Offline backend badge (`GET /health` with auto-poll & click-to-retry), **Load Demo Batch** (`POST /api/reconcile/demo`), and **Upload Files** drag-and-drop modal (`POST /api/reconcile` with `invoices_file` + `bank_file`, accepting JSON/CSV/PDF/PNG/JPEG/WebP).
- [x] 4 KPI cards (Total Invoiced, Auto-Matched incl. TDS breakdown, Amount at Risk, Unpaid / Missing), interactive `recharts` status breakdown horizontal bar chart synced with clickable status filter pills, `45d+ MSME Alert` filter pill, search bar, and CSV-injection-safe **Export CSV** button.
- [x] Sortable reconciliation ledger table with color-coded badges for all 8 statuses, `45d+ MSME Alert` badge when `days_overdue > 45`, null-safe handling (`buyer_name: null`, null bank fields), and `variance_amount` sign aligned to `expected - received`.
- [x] Right-side Proof Drawer with `math_breakdown` table, plain-English explanation, copyable UTR/bank narration, and Follow-Up Generator (`polite | firm | msme_45day`, `en | hinglish`, `POST /api/followup`, Copy button, safe-URL **Open in WhatsApp** button).
- [x] Verified clean `npm run build` (`tsc --noEmit && vite build`, 0 errors) and Indian rupee formatting output. Graceful offline/empty/loading/error states work cleanly when FastAPI isn't running.

## Antigravity (`backend/app/document_ai/` + `backend/app/agents/`)

- [x] **Task 1–3 (`backend/app/document_ai/`)**:
  - `ocr.py` — PyMuPDF text extraction, block bounding boxes (`TextBlock`), table extraction (`ExtractedTable` via `find_tables()`), corrupt-PDF resilience, low-density scanned detection, optional local `tesseract` CLI hook, and documented tool evaluation (PyMuPDF + optional Tesseract + multimodal AI fallback; PaddleOCR/Docling deferred due to cp315/footprint).
  - `classification.py` — deterministic `INVOICE | BANK_STATEMENT | CREDIT_NOTE | UNKNOWN` classifier with confidence + signals.
  - `extraction.py` — layout-aware, source-attributed field extraction (`ExtractedField` with `source_text`, `page`, `bbox`, `confidence`); missing fields stay `None` (never fabricated).
  - `validation.py` — consistency checks (`subtotal + tax != total`), duplicate document SHA-256 detection, invalid/negative amounts, missing-field warnings, duplicate/conflicting UTR detection, and prompt-injection detection & `<UNTRUSTED_DOCUMENT_DATA>` isolation.
  - `invoice_parser.py` & `bank_parser.py` — unified verified parsing aligned to Codex's `backend/app/schemas/models.py` (`Invoice`, `BankCredit`).
- [x] **Task 4–5 (`backend/app/agents/`)**:
  - `investigation.py` — structured `InvestigationReport` separating `confirmed_facts`, `hypotheses`, `missing_information`, `evidence_items`, `recommended_actions`, and optional human-review `clarification_draft`; `overrides_engine_math=False` always. Flags embedded prompt-injection narrations.
  - `explanation.py` — math-anchored plain-English explanation; optional AI polish rejects unverified digits/currency/percentages.
  - `draft_generator.py` — human-reviewed WhatsApp/email drafts (`requires_human_approval=True`, `auto_sent=False`).
  - `assistant.py` — evidence-grounded Q&A assistant (`answer_reconciliation_question`) with `AssistantFilters`, citations, strong non-LLM deterministic fallback, prompt-injection guard, and hallucination rejection on AI wording.
- [x] **Task 6 (Evaluation)**: Added `backend/tests/test_ai_evaluation.py` testing extraction accuracy, tables/bboxes, OCR errors, `null` honesty, arithmetic/conflict validation, explanation separation, citation attribution, hallucination rejection, and prompt-injection defense.
- [x] **Task 7 (Boundary)**: Strictly avoided modifying `frontend/` or Codex's `backend/app/{api,database,schemas,reconciliation,main.py}`. Callable interfaces exported from `backend/app/document_ai/__init__.py` and `backend/app/agents/__init__.py`.

## Contributor (Frontend)

- [x] Added Newsreader to the landing page and strengthened the particle flow, pointer response and keyboard-accessible ripple control. Motion still pauses offscreen and respects reduced-motion preferences.
- [x] Added the invoice split view with live balance summaries and payment evidence. Sorting, filtering, bulk selection and CSV export remain available in Table view. Verified the demo workflow in Edge at desktop and mobile widths, plus lint, unit tests and the production build.

- [x] Applied the invoice workbench styling to Overview and Reconciliation using shared summary, list, and detail components. The reconciliation table and candidate review remain available. Verified the live demo, evidence navigation and responsive layouts from 320px to 1440px.

- [x] Matched Discrepancies and Follow-ups to the shared workspace split view. Verified filtered evidence, linked draft generation, editing and handoff against the isolated demo API, plus mobile stacking and dark and light accessibility checks.

- [x] Styled Reports and Analytics with the shared split workspace, peach CSV action, and stacked mobile run history. Verified demo CSV export, legacy report fallback, and layouts from 320px through desktop.

- [x] Restyled bank statement upload with the shared charcoal and peach split layout and file readiness status. Polished the desktop workspace, Audit, Settings, and landing actions. Verified the sample upload through the API and checked the desktop routes in Edge.

- [x] Applied the ivory and sage workspace theme, added a dated payment chart and allocation gauge, and opened the latest saved run on Overview. Checked all nine desktop routes in light and dark themes.

- [x] Balanced workspace colors with slate, sand and muted accents. Verified desktop background motion, reduced motion and both themes on all nine routes.

- [x] Redesigned the landing page with a kinetic FinVerity wordmark, ember particles and a reversible sample invoice. Verified motion controls, keyboard interaction, workspace links, lint, tests and build.

- [x] Synced landing colors and particles with the workspace theme. Verified light and dark preferences across reloads, keyboard controls, and navigation.

- [x] Restored the original black and orange landing page and applied its palette to the workspace. Dark is the default with a saved light option. Checked all nine routes and the landing page in both settings.

- [x] Linked landing hero and workflow with scroll-driven particles, glow and invoice motion. Checked reverse scrolling, keyboard navigation, pause and reduced motion.

- [x] Softened selected sidebar items and verified contrast in both themes.

- [x] Added soft workflow tab transitions and preserved the invoice flip across steps. Verified keyboard, rapid switching, and reduced motion.

- [x] Synced the draft step with the other workflow flips and checked invoice-to-draft switching in Edge.

- [x] Added a first-visit animated sample walkthrough to Start reconciliation. Verified automatic completion, skip, replay, reduced motion and repeat visits.

- [x] Styled the workspace scrollbar and simplified the header connection indicator. Verified light and dark themes and connection retry.

- [x] Refined the workspace run selector, record selection, invoice filters, and empty states. Direct links to data pages now open the latest saved run. Verified responsive views and the workspace search label.

- [x] Replaced the uploaded-files badge with plain run metadata and reduced the live header status to an icon. Verified the offline label and connection retry.

- [x] Added a cinematic landing footer with original copper coin artwork and tested the workspace and onboarding links, mobile layout, and accessibility.

- [x] Added Product, Resources, and Contact links to the landing footer. GitHub Issues is the public support channel. Verified footer links and responsive accessibility.

- [x] Added subtle footer coin parallax tied to scrolling and the landing motion controls. Verified reverse scrolling, pause, reduced motion, and mobile fit.

## BLOCKERS / CONTRACT REQUESTS

- Codex: New source preview and correction, period rollover, import mapping, assignment, report and pilot sign-in screens await frontend ownership approval or contributor wiring. The API is ready to integrate. Source page locations are available for confidently identified PDF text pages. Scanned-page coordinates still require the document intelligence pipeline.
