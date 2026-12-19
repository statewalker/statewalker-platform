# Throwaway: Dockview 8.9.1 under dir="rtl" (statewalker/statewalker-root#912)

Not for main. `index.html?mode=ltr|rtl|fallback|dockltr` loads `dockview-core.js` (copy it from
`node_modules/.pnpm/dockview-core@8.9.1/node_modules/dockview-core/dist/`), and `probe.cjs` and
`probe2.cjs` (Playwright) measure sashes, sash drags, tab drops, floating groups, JSON round
trips, tab reordering and overflow in each mode. The screenshots are theirs, at deviceScaleFactor 2.

- `rtl`: the document is rtl, nothing else.
- `fallback`: the ADR's fallback: the dock is ltr, its tab strips and the panels' contents rtl.
- `dockltr`: the dock and its tab strips are ltr, each tab label `dir="auto"`, the panels' contents rtl.
