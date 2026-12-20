# FinVerity frontend plan

The React, TypeScript and Vite frontend owns the presentation and workflow. FastAPI owns parsing, invoice matching, settlement calculations, and saved run history.

| Phase | Delivery |
| --- | --- |
| Repository and reference audit | Review `AGENTS.md`, `CONTRACT.md`, the v2 allocation ledger notes and the latest `origin/main` before editing |
| Design system | Charcoal and ember application with a light preference, typography, tables, filters, evidence and status states |
| Application shell | Workspace navigation, search, optional product introduction and settings |
| Finance workbench | Active-run overview, confirmed balances, invoice register, bank statement upload and date-scoped history |
| Reconciliation | Confirmed allocation and candidate review, disagreement evidence and audit history |
| Communication | Editable email and WhatsApp drafts with an explicit handoff |
| Integration and polish | Live API validation, fallback compatibility, accessibility and responsive browser checks |

The UI uses the existing run model. Workspace accounts, progress events, stored document bytes, invoice editing and independent case management depend on backend capabilities. See [FRONTEND_API_CONTRACTS.md](FRONTEND_API_CONTRACTS.md).
