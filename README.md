# FinVerity

FinVerity reconciles invoices and bank credits, explains discrepancies with source evidence, and helps a reviewer prepare follow-up drafts. The reconciliation ledger works in integer paise and holds ambiguous allocations for review.

## Run the demo

```sh
docker compose up --build
```

Open the [workspace](http://localhost:5173), then choose **Load Demo Batch**. The backend health check is at [port 8000](http://localhost:8000/health) and interactive API docs are at [/docs](http://localhost:8000/docs). The local stack uses persistent SQLite and file storage. It binds to loopback.

To run the services directly, install `backend/requirements-dev.txt`, launch `python -m uvicorn backend.app.main:app --port 8000` from the repository root, and run `npm ci` followed by `npm run dev` in `frontend/`.

## Suggested demo walkthrough

1. Load the synthetic batch and open Reconciliation. Compare a direct match with an unresolved deduction.
2. Open Discrepancies and select a finding to inspect confirmed facts and review items. The evidence API returns the extracted record and the original file or its verified location when available.
3. Open a candidate, preview an override with the same revision, and review it. Check Audit for the recorded decision.
4. Export the ledger or use the period report for open-balance aging and review history.

[Example API responses](shared/demo_data/ledger_api_example.json) · [Ledger API](backend/app/api/LEDGER.md) · [Workspace additions](backend/app/api/WORKSPACE.md) · [Team handoff](HANDOFF.md)

The GitHub workflow runs backend tests, frontend lint/tests/build, and a Chromium demo smoke test against PostgreSQL. Its artifacts include a screenshot of the built app.

## Access modes

The default stack is a local demo for synthetic data. The optional pilot API mode authenticates bearer tokens, separates each workspace into its own database and document directory, and supports editor, reviewer, admin, and viewer roles. Use the [workspace documentation](backend/app/api/WORKSPACE.md) to configure pilot access, second approval, and retention. Keep real documents out of the default unauthenticated demo.
