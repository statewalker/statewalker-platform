---
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
"@statewalker/core.ui.view-shadcn": minor
"@statewalker/system.files": minor
"@statewalker/system.workbench": minor
---

Views draw charts: `chart(id, bind("/costs"))` of `@statewalker/core.sdk/a2ui` draws rows as bars, lines, areas or dots, with the same rows as a table.

- `chartData(spec)` gives what a `ChartSpec` draws, or why nothing can be drawn.
- The page's component is `Chart`, in the colours `--chart-1` to `--chart-8` of `styles.css`. Observable Plot is loaded with the first chart.
- `@statewalker/system.files/csv` reads a CSV text into rows (`parseCsv`, `decodeText`).
- `@statewalker/core.ui.view-shadcn` has the icon `chart-column`.
