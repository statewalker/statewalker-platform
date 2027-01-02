# Kitchen sink

Every fragment of the platform in one application, with sample files of every kind, to see and test
how they work together: documents and their versions, folders kept the same, projects built, tested
and shown as they run, notebooks, scripts, agents, wikis and processes. Try a feature here before
you choose the fragments of an application of your own.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.kitchen-sink`, "Kitchen sink", version 1.0.0.

**Fragments:** [`system.files`](../../fragments/system.files), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.help`](../../fragments/system.help), [`system.members`](../../fragments/system.members), [`system.jobs`](../../fragments/system.jobs), [`system.explorer`](../../fragments/system.explorer), [`system.s3`](../../fragments/system.s3), [`system.peers`](../../fragments/system.peers), [`system.fragments`](../../fragments/system.fragments), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), [`org.statewalker.typescript`](../../fragments/org.statewalker.typescript), [`org.statewalker.javascript`](../../fragments/org.statewalker.javascript), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.svg`](../../fragments/org.statewalker.svg), [`org.statewalker.image-tools`](../../fragments/org.statewalker.image-tools), [`org.statewalker.document-tools`](../../fragments/org.statewalker.document-tools), [`org.statewalker.office`](../../fragments/org.statewalker.office), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.pdf-tools`](../../fragments/org.statewalker.pdf-tools), [`org.statewalker.ocr`](../../fragments/org.statewalker.ocr), [`org.statewalker.transcripts`](../../fragments/org.statewalker.transcripts), [`org.statewalker.translate`](../../fragments/org.statewalker.translate), [`org.statewalker.charts`](../../fragments/org.statewalker.charts), [`org.statewalker.sql-tables`](../../fragments/org.statewalker.sql-tables), [`org.statewalker.sql-pages`](../../fragments/org.statewalker.sql-pages), [`org.statewalker.web-pages`](../../fragments/org.statewalker.web-pages), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.folder-sync`](../../fragments/org.statewalker.folder-sync), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.build-bundle`](../../fragments/org.statewalker.build-bundle), [`org.statewalker.build-modules`](../../fragments/org.statewalker.build-modules), [`org.statewalker.build-notebooks`](../../fragments/org.statewalker.build-notebooks), [`org.statewalker.build-astro`](../../fragments/org.statewalker.build-astro), [`org.statewalker.build-fragment`](../../fragments/org.statewalker.build-fragment), [`org.statewalker.build-tests`](../../fragments/org.statewalker.build-tests), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.scripts`](../../fragments/org.statewalker.scripts), [`org.statewalker.workers`](../../fragments/org.statewalker.workers), [`org.statewalker.deploy`](../../fragments/org.statewalker.deploy), [`system.agents`](../../fragments/system.agents), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.mcp-servers`](../../fragments/org.statewalker.mcp-servers), [`org.statewalker.developer`](../../fragments/org.statewalker.developer), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.collections`](../../fragments/org.statewalker.collections), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`org.statewalker.sites`](../../fragments/org.statewalker.sites), [`org.statewalker.reports`](../../fragments/org.statewalker.reports), [`org.statewalker.summaries`](../../fragments/org.statewalker.summaries), [`org.statewalker.extractions`](../../fragments/org.statewalker.extractions), [`org.statewalker.drawing`](../../fragments/org.statewalker.drawing), [`org.statewalker.map-archives`](../../fragments/org.statewalker.map-archives), [`org.statewalker.geo-layers`](../../fragments/org.statewalker.geo-layers), [`org.statewalker.maps`](../../fragments/org.statewalker.maps), [`org.statewalker.floor-plan`](../../fragments/org.statewalker.floor-plan), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.notes-export`](../../fragments/org.statewalker.notes-export), [`org.statewalker.todos`](../../fragments/org.statewalker.todos), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), [`org.statewalker.matrix`](../../fragments/org.statewalker.matrix), [`org.statewalker.household`](../../fragments/org.statewalker.household), [`org.statewalker.research`](../../fragments/org.statewalker.research), [`org.statewalker.development`](../../fragments/org.statewalker.development).

**Opens on:** `system.explorer/show-explorer`, `org.statewalker.git/show`, `org.statewalker.collections/show`, `org.statewalker.preview/show`, `org.statewalker.chat/sessions`, `org.statewalker.build/show`, `org.statewalker.build-tests/show`.

**Setting defaults:** `org.statewalker.fsm-process/library` `"examples"`.
<!-- provides:end -->

Six places group its views: Files, Notes, Ask, Build, Share and Activity. The open files stay from
one place to the next. What is set once (storages, indexes, servers of tools, what the model used)
is in the settings.

It is a list of fragments, its places and a layout, with no code of its own. A new workspace starts with the
files of [web/assets/samples](web/assets/samples), and its page opens on
[`welcome.md`](web/assets/samples/welcome.md), which says what to try:

| Files | What they show |
| --- | --- |
| `documents/` | Word, Excel, PowerPoint, PDF and a picture in their viewers; the Word offer is edited in place, and its versions are compared |
| `cabin/`, `data/` | Markdown beside its preview or as rich text; a table drawn as a chart, also inside a text; the budget's tabs and the table asked in SQL, and the budget as a page made of queries |
| `web/` | a web app that is built, tested and shown as you type |
| `lab/` | a site of notebooks with charts, tables asked in SQL, a form and a script behind it, which can be deployed |
| `tools/` | a script with its runs, schedule and data; a page made of queries with a search, and forms that change the data |

Its views [at start](tests/screenshots/1-start.png), [with two versions of a Word
file](tests/screenshots/2-versions.png), [with a project under git](tests/screenshots/3-project.png)
[with a budget asked in SQL](tests/screenshots/4-sql.png),
[with several queries in one file](tests/screenshots/10-sql-queries.png),
[with two files in one database, as a chart](tests/screenshots/5-database.png),
[with a page made of queries](tests/screenshots/6-sql-page.png), [with a notebook that asks its
project's tables](tests/screenshots/7-notebook.png), [with a page whose form added a
row](tests/screenshots/8-sql-form.png), [with the text of a
recording](tests/screenshots/9-transcribe.png), [with a part of a PDF marked to be blacked
out](tests/screenshots/9-black-out.png), [with a form signed by
hand](tests/screenshots/9-sign.png), [with the plan of the cabin as a
drawing](tests/screenshots/10-drawing.png), [with that plan worked in inside a
note](tests/screenshots/11-drawing-in-a-note.png), [with a map of a village as a GeoJSON
file](tests/screenshots/12-map-of-a-village.png), [with a house plan as a model in three
dimensions](tests/screenshots/13-house-in-3d.png), [with an SVG picture in the editor of
drawings](tests/screenshots/14-svg.png), [with a region of the map of the world about to be
downloaded](tests/screenshots/15-base-maps.png), [with a map and its
places](tests/screenshots/16-map.png) and [with that map in a
note](tests/screenshots/17-map-in-a-note.png).

**Left out:** the examples [`org.statewalker.hello`](../../fragments/org.statewalker.hello),
[`org.statewalker.tally`](../../fragments/org.statewalker.tally) and
[`org.statewalker.planner`](../../fragments/org.statewalker.planner), the trial
[`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox), and
[`org.statewalker.extractions`](../../fragments/org.statewalker.extractions), which has only functions
for other code yet.

**Limits.**

- The first build of the notebooks fetches their packages, which takes up to a minute. On CellB on
  Node, one process serves everybody, and the others wait meanwhile.
- The chats, the wiki's answers, the reports and the summaries need a model and its key, set by the
  owner in the page. On plain Node no agent runs.
- Matrix rooms need a Matrix server of yours, and sharing a project with a peer needs a mesh that
  both have joined.
- DuckDB, for SQL over data files on the host, needs more memory than Cloudflare gives a Durable
  Object: take `useDuckDb` out of `src/hosts/entry-workerd.ts` before deploying there. People still
  query files in the page.
- An editor marks a script's import of `@statewalker/fragment.scripts/api` as not found. It runs.

## Requires

- Node 24 and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/kitchen-sink.app^..." run build`.
- Chromium for `node scripts/run.ts browser` and `screenshots`: the machine's Chrome if there is
  one, else Playwright's (`pnpm exec playwright-core install chromium`); `CHROME=/path` picks another.
- 2 GB of memory for a server, 3 GB while it starts or builds projects.

## Use

```sh
pnpm --filter "@statewalker/kitchen-sink.app^..." run build   # the packages it uses, from the root
cd apps/kitchen-sink
pnpm model            # optional: search by meaning
pnpm ocr              # optional: the text of scanned pages and pictures
pnpm speech           # optional: the text of recordings (93 MB)
pnpm build            # workerd/ and web/build/
pnpm serve cellb      # its page on CellB on Node; `pnpm serve browser`: in the tab
pnpm test             # its fragments, its samples, and an installation on a server
pnpm cellb            # its scenario on a host: node, workerd, cellb, browser
pnpm views            # opens every view and dialog of its menus, and looks at each
pnpm screenshots      # its views into tests/screenshots/
```

[server/README.md](server/README.md) installs it on a server, in a container.

To make an application of your own, copy [`apps/template`](../template) and name the fragments you
want in its `application.ts` and `catalog.ts`, as this application does.

## Test

- `tests/kitchen-sink.test.ts`: every fragment of the repository is in it, or is named there as left
  out, with its languages; the list of samples names every sample file.
- `tests/agent.test.ts`: [use cases](../../docs/use-cases.md) carried out by an agent from outside, over MCP
  alone, with no page open and no model: a person answers what its client is asked.
- `tests/the-roof.test.ts`: the story "The roof" of those use cases, six in a row in one workspace, by the commands
  behind the menus, Alice and Bob each as themselves: the offer as it was agreed is found, read by Bob and copied.
- `node scripts/agent-cases.ts [case …]`: ten use cases given to the application's assistant in a person's
  words, with a real model behind `MODEL_ENDPOINT`. `agent-cases.json` tells which were done, the calls made
  and those that failed. It spends the model's budget, so no CI job runs it.
- `tests/server.test.ts`: the build its hosts run, installed by the server's commands; a person let in by a
  link runs a script; projects' pages have a domain of their own.
- `node scripts/run.ts cellb` and `browser` (the CI jobs `kitchen-sink (cellb)` and
  `kitchen-sink (browser)`), also `workerd`: documents of four kinds read as text, a Word file changed
  with two versions kept, a project tested, built and committed, a script run, a folder synchronized
  with another storage both ways, a search that finds the changes, and all of it there after a restart. In the
  browser, then its page: the samples, the chart, the app running beside it, and each document in its viewer.
- `node scripts/run.ts views`: every view and dialog that its menus open, chosen in the menu on a desktop and on a
  phone, and looked at by general rules: it opens and holds something, its controls have names and enough contrast, no internal id or
  "Something went wrong" is on the screen, nothing scrolls sideways, Escape closes a dialog and the focus comes back.
  What is wrong today is listed in `tests/views.known.json`. The run fails on anything new, and on a listed finding
  that is mended until it leaves the list: `node scripts/run.ts views write` writes it anew. The report and the
  pictures are in `data/views/`.
- `node scripts/run.ts users cellb` and `workerd` (the CI jobs `three users (cellb)` and
  `three users (workerd)`): three users at work at the same time, each in an application of their own, with
  their own files mounted and every name the same. Nothing one of them receives holds another's
  data, and on the server's disk each fragment has a Durable Object per user.
- `node scripts/run.ts accounts cellb` and `workerd` (the CI jobs `two accounts (cellb)` and
  `two accounts (workerd)`): two accounts at work at the same time, each in three applications, the
  [notes](../notes), the [code studio](../code-studio) and the kitchen sink, side by side on one
  server. Nothing of one application reaches another, of the same account or not, and each fragment
  has a Durable Object per application. What is the account's is in all its applications: the
  model its agents use and its key, and the folders of the server's disk it mounts.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 7 of 7: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.host`](../../packages/core.host), [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`devkit.app.node`](../../packages/devkit.app.node), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.build-astro`](../../fragments/org.statewalker.build-astro), [`org.statewalker.build-bundle`](../../fragments/org.statewalker.build-bundle), [`org.statewalker.build-fragment`](../../fragments/org.statewalker.build-fragment), [`org.statewalker.build-modules`](../../fragments/org.statewalker.build-modules), [`org.statewalker.build-notebooks`](../../fragments/org.statewalker.build-notebooks), [`org.statewalker.build-tests`](../../fragments/org.statewalker.build-tests), [`org.statewalker.charts`](../../fragments/org.statewalker.charts), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.collections`](../../fragments/org.statewalker.collections), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.deploy`](../../fragments/org.statewalker.deploy), [`org.statewalker.developer`](../../fragments/org.statewalker.developer), [`org.statewalker.development`](../../fragments/org.statewalker.development), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.document-tools`](../../fragments/org.statewalker.document-tools), [`org.statewalker.drawing`](../../fragments/org.statewalker.drawing), [`org.statewalker.extractions`](../../fragments/org.statewalker.extractions), [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync), [`org.statewalker.floor-plan`](../../fragments/org.statewalker.floor-plan), [`org.statewalker.folder-sync`](../../fragments/org.statewalker.folder-sync), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), [`org.statewalker.geo-layers`](../../fragments/org.statewalker.geo-layers), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.household`](../../fragments/org.statewalker.household), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.image-tools`](../../fragments/org.statewalker.image-tools), [`org.statewalker.javascript`](../../fragments/org.statewalker.javascript), [`org.statewalker.map-archives`](../../fragments/org.statewalker.map-archives), [`org.statewalker.maps`](../../fragments/org.statewalker.maps), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.matrix`](../../fragments/org.statewalker.matrix), [`org.statewalker.mcp-servers`](../../fragments/org.statewalker.mcp-servers), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.notes-export`](../../fragments/org.statewalker.notes-export), [`org.statewalker.ocr`](../../fragments/org.statewalker.ocr), [`org.statewalker.office`](../../fragments/org.statewalker.office), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.pdf-tools`](../../fragments/org.statewalker.pdf-tools), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.reports`](../../fragments/org.statewalker.reports), [`org.statewalker.research`](../../fragments/org.statewalker.research), [`org.statewalker.scripts`](../../fragments/org.statewalker.scripts), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.sites`](../../fragments/org.statewalker.sites), [`org.statewalker.sql-pages`](../../fragments/org.statewalker.sql-pages), [`org.statewalker.sql-tables`](../../fragments/org.statewalker.sql-tables), [`org.statewalker.summaries`](../../fragments/org.statewalker.summaries), [`org.statewalker.svg`](../../fragments/org.statewalker.svg), [`org.statewalker.todos`](../../fragments/org.statewalker.todos), [`org.statewalker.transcripts`](../../fragments/org.statewalker.transcripts), [`org.statewalker.translate`](../../fragments/org.statewalker.translate), [`org.statewalker.typescript`](../../fragments/org.statewalker.typescript), [`org.statewalker.web-pages`](../../fragments/org.statewalker.web-pages), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`org.statewalker.workers`](../../fragments/org.statewalker.workers), [`system.agents`](../../fragments/system.agents), [`system.explorer`](../../fragments/system.explorer), [`system.files`](../../fragments/system.files), [`system.fragments`](../../fragments/system.fragments), [`system.help`](../../fragments/system.help), [`system.jobs`](../../fragments/system.jobs), [`system.l10n`](../../fragments/system.l10n), [`system.members`](../../fragments/system.members), [`system.peers`](../../fragments/system.peers), [`system.s3`](../../fragments/system.s3), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->
