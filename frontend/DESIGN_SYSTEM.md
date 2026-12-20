# FinVerity design system

Dark is the default. Light is selectable under Settings. Appearance is the only user preference saved to browser storage. Theme tokens live in `src/theme.css` and use a charcoal page, layered neutral surfaces, ember actions and independent success, warning and error states.

- Geist is the application typeface. The product introduction uses an editorial serif. Amounts use tabular figures and Indian rupee formatting.
- Page titles and section labels establish hierarchy. Tables are the primary layout for dense records. A native dialog puts invoice and bank evidence side by side, with a single-column layout on narrow screens.
- Use the primary button for the main action. Record links, disclosure controls, and statuses use text labels alongside icons or color.
- Financial displays use confirmed ledger balances. Historical summaries, synthetic demos and uploaded runs retain visible source labels.
- [Scrolltide](https://www.scrolltide.co/shaders) informed the introduction’s restrained motion. [Backgrounds Supply](https://backgrounds.supply/) informed the original grid and line treatment. [Money in Check](https://cloudstudio.es/work/moneyincheck) informed the editorial display. The [Dribbble receivables listing](https://dribbble.com/search/invoice-platform) informed the distinction between balance summaries and transaction tables. The introduction uses a local canvas and CSS, with no third-party visual assets.
- Animation is restricted to the introduction and existing state transitions. The canvas pauses offscreen or when the tab is hidden and shows a still frame with reduced motion.
