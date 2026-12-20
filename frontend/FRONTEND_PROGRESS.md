# Frontend progress

- Base branch `codex/dashboard-ui` uses the upstream v2 allocation ledger and supports historical v2 and v1.
- Added the optional product introduction and dark/light appearance, workspace search and navigation, run comparisons and activity, invoice filters and selection, split-view evidence, upload preparation, and editable follow-up drafts.
- Keep the frontend-only change set separate from backend team work. Fetch and read upstream changes before a new development session, and review the API notes before changing integrations.
- Local checks are documented by the frontend scripts `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`. See [FRONTEND_API_CONTRACTS.md](FRONTEND_API_CONTRACTS.md) for backend constraints.

## Verification

Lint, TypeScript, five unit tests and the production build passed. Edge browser tests used a separate local database and verified the demo, combined JSON upload, workspace search, invoice sorting and selection, settlement decisions, editable drafts, audited CSV export and offline behavior. Responsive checks covered 320, 390, 820, 1100 and 1440 pixels. The dark overview, invoice dialog, investigation, follow-ups, light settings, introduction and mobile investigation passed the automated accessibility scans used for this release.

## Editorial homepage

The public entry now opens the editorial landing at the site root and keeps the workspace at `#overview`. The page uses original WebP artwork and interactive, labelled workflow examples without fetching financial data before visiting the workspace. Browser checks verified its main links, reduced-motion layout, responsive widths from 320 to 1440 pixels, and automated accessibility.