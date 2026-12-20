# FinVerity

FinVerity is a 6-hour hackathon MVP for AI-assisted B2B invoice-to-payment reconciliation.

## Reconciliation rule

**NEVER let an LLM do arithmetic or matching.** Python performs all matching and calculations, including TDS and subset-sum math. An LLM may only extract fields from PDFs or images and draft follow-up messages.

## File ownership

| Agent | Exclusive write access |
| --- | --- |
| Codex (Backend) | `backend/`, `shared/demo_data/`, `tests/` |
| Antigravity (Frontend) | `frontend/` |

Keep edits within your assigned paths. Read `CONTRACT.md` before starting work. Neither agent may edit it without first asking the human and receiving approval.

Both agents update `HANDOFF.md`. Check off work only in your own section. Append blockers and proposed contract changes under **BLOCKERS / CONTRACT REQUESTS**, prefixed with your agent name. Re-read the file before each update and change only the relevant lines. Stage only your own changes.

## Stack

- Backend runs FastAPI on `http://localhost:8000` with CORS enabled for `http://localhost:5173`.
- Frontend runs React, Vite, Tailwind CSS, `lucide-react`, and `recharts` on `http://localhost:5173`.
- No database or authentication.
- `GEMINI_API_KEY` and `OPENAI_API_KEY` are optional. Fall back to templates for follow-up messages when no key is available.
