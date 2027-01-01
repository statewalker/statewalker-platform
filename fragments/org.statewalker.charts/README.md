# @statewalker/fragment.charts

A chart of a table: a CSV, TSV or JSON file of a project, or a few rows given with the call. It is shown in a page, in a note, in an answer of the assistant or in a tab, as bars, lines, areas or dots, with the same numbers as a table one click away.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.charts/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `chart` | Chart | read |  | `bad-uri`, `storage-unavailable`, `nothing-given`, `bad-address`, `not-found`, `found-elsewhere`, `not-rows`, `too-large`, `no-column`, `no-numbers`, `too-many-series` |
| `make` | Chart from a Table… | read |  | `no-table`, `refused` |

**View types**

`org.statewalker.charts/chart-result`, `org.statewalker.charts/make`

**Menu items and keys**

- File: Chart from a Table… (`make`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/file-actions` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- `DrawChart` (`chart`) reads the rows as its caller and answers what is drawn: `{ rows, kind?, x?, y?, by?, stack?, title? }`, core.sdk's `ChartSpec`, with only the columns it draws. Its result view is the page's `Chart`, so the answer is a chart wherever a call's answer is shown: the slot of a `view` block, a call in a chat, a target of `runtime.run`.
- `MakeChart` (`make`) needs no code: **Show as a Chart…** in the menu of a CSV, TSV or JSON file, or **New › Chart from a Table…** in the File menu, opens the table as a chart. The person chooses its kind and columns, and **Put into a Page…** adds the `view` block at the end of a page. The view is one per member and table, and reads and writes with that member's rights.
- Only `file` or `rows` is needed. `file` is a whole address, or one from the page the block stands in (`embedIn`). Without `x`, the first column; without `y`, the first column of numbers beside it; `y` may be a list, each column a series. `by` names the column whose values are the series. Names get bars and dates or numbers a line, unless `kind` says otherwise.
- Rows with the same `x` are added up, except as dots. Numbers may have a decimal comma. Dates are ISO's (`2027-03`, `2027-03-14`).
- It refuses with a declared error what can't be drawn: no such file (it names the folder it looked in, and the one other file of that name when there is one, as the page would name it), no such column (it names those there are), a column that holds more than numbers, more than 8 series, more than 5,000 rows or 200 columns, a file over 2 MB, more than 250,000 characters in the columns drawn (the host draws no larger answer).
- An answer is not reloaded when its file changes: **Refresh** beside it reads the file again, and so does opening the page.

## Requires

- `@statewalker/system.files`: the file's bytes, through its commands and so with the caller's rights, its CSV reader, and the menu of a file (`FileActions`).
- `@statewalker/system.l10n` (`L10n`) for its texts, the runtime's `Views` for its view, and `@statewalker/system.workbench` for its dialogs and its help page (`HelpSource`).
- The page's `Chart` (`@statewalker/core.shell.browser`) draws it. This fragment has no client half.

## Use

In a page, a note or an answer of the assistant:

````markdown
```view
command: org.statewalker.charts/chart
args: { file: data/costs.csv, x: month, y: cost, by: room }
```
````

From code, in a slot of an open view:

```ts
await ctx.runtime.run(
  DrawChart,
  { rows: [{ room: "Kitchen", cost: 40 }, { room: "Bath", cost: 25 }] },
  { target: { slot: "below", in: view } },
);
```

A view of your own needs no command for a chart: it names the component, `chart("costs", bind("/costs"))` of `@statewalker/core.sdk/a2ui`, over a `ChartSpec` in its data.

## Test

- `tests/contract.test.ts`: the commands' contracts, and that the fragment has no server part.
- `tests/rows.test.ts`: the rows of CSV, TSV and JSON texts.
- `tests/app.test.ts` (Node, its own test application): a file read from the page that names it, rows given, each refusal, a stranger refused, the chart in the slot of a page's block, a chart made of a table and put into a page.
- `tests/l10n.test.ts`: every text in German, French and Russian.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.sites`](../org.statewalker.sites), [`apps/chat`](../../apps/chat), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/research`](../../apps/research).
<!-- layer:end -->
