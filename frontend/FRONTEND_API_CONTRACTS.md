# Frontend API contracts

Configure `VITE_API_URL` in the frontend environment. The local default is `http://localhost:8000`. Source contracts are [CONTRACT.md](../CONTRACT.md) and [allocation ledger notes](../backend/app/api/LEDGER.md).

| Workflow | Actual API and behavior |
| --- | --- |
| Connection | `GET /health` |
| List and open runs | `GET /api/v2/runs` and `GET /api/v2/runs/{run_id}` |
| Demo | `POST /api/v2/runs/demo`; the canonical synthetic run is labelled Demo data |
| Upload | `POST /api/v2/runs` with one invoice register and one bank statement. Multiple local JSON registers can be combined into that one request, subject to the same limits |
| Invoice and payment records | `GET /api/v2/runs/{run_id}/records`; parsed fields and document references |
| Ledger and investigation | `GET /api/v2/runs/{run_id}/ledger` and `/investigation`; balance amounts are integer paise and evidence is separated from pending review |
| Candidate review | `POST /api/v2/runs/{run_id}/matches/{candidate_id}/review` with the last observed revision. Reload on conflict |
| Drafts | `POST /api/v2/results/{db_id}/followup`; edited drafts are local. The app prompts before opening WhatsApp. Actual sending happens in the external client |
| Audit and export | `GET /api/v2/runs/{run_id}/audit` and `/export.csv?view=ledger`. Invoice selection exports are scoped client-side CSVs from already loaded balances |
| Older integrations | Historical v2 runs retain their review and display paths. The v1 demo, upload and follow-up routes remain supported without persistence |

The upload request is synchronous. The UI shows file validation and a pending backend request. It cannot show per-file extraction phases, resumable tasks or byte progress reported by the backend. The API returns source metadata, not stored file bytes. Local image previews exist before submission. Multiple PDFs, images or spreadsheets cannot be sent as an invoice batch through the current API.

The backend exposes deterministic investigation facts and versioned candidate decisions. Separate generated explanations, case status and notes outside candidate review, workspace accounts and profiles, notifications, invoice CRUD, and a dedicated rerun operation are not currently exposed. The follow-up provider may fall back to templates. Draft labels never assert which provider was used when the backend does not identify it.
