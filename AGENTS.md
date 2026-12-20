# FinVerity

FinVerity is a 6-hour hackathon MVP for AI-assisted B2B invoice-to-payment reconciliation.

## Reconciliation rule

**NEVER let an LLM do arithmetic or matching.** Python performs all matching and calculations, including TDS and subset-sum math. An LLM may only extract fields from PDFs or images and draft follow-up messages.

## File ownership

| Agent | Exclusive write access |
| --- | --- |
| Codex | `backend/app/api/`, `backend/app/database/`, `backend/app/schemas/`, `backend/app/reconciliation/`, `backend/app/main.py`, root backend API and reconciliation compatibility modules, `backend/services.py`, `backend/security.py`, `backend/validators.py`, `backend/requirements*.txt`, `backend/tests/test_matcher.py`, `backend/tests/test_reconova_v2.py`, `shared/demo_data/` |
| Antigravity | `backend/app/document_ai/`, `backend/app/agents/`, `backend/document_pipeline.py`, `backend/llm_service.py`, `backend/providers.py`, `backend/tests/test_document_ai_agents.py` |
| Contributor | `frontend/` |

Keep edits within your assigned paths. Read `CONTRACT.md` before starting work. Only edit it with the human's approval.

Everyone updates `HANDOFF.md`. Check off work only in your own section. Append blockers and proposed contract changes under **BLOCKERS / CONTRACT REQUESTS**, prefixed with your agent name. Re-read the file before each update and change only the relevant lines. Stage only your own changes.

## Stack

- Backend runs FastAPI on `http://localhost:8000` with CORS enabled for `http://localhost:5173`.
- Frontend runs React, Vite, Tailwind CSS, `lucide-react`, and `recharts` on `http://localhost:5173`.
- The original contract routes are stateless. Existing v2 routes use SQLAlchemy persistence with a local SQLite default. The MVP has no authentication.
- `GEMINI_API_KEY` and `OPENAI_API_KEY` are optional. Fall back to templates for follow-up messages when no key is available.
