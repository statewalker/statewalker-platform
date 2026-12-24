# Processes

Run and debug business processes built as state machines. Pick a process from the library, start
it from a form, answer its requests (questions, files, approvals), and step through a run in the
debugger with breakpoints, watches and a timeline. Each member's runs are also their jobs in the
Jobs views, where they follow and cancel them. A second application, Process examples, opens the
same views on a library of example processes.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.processes`, "Processes", version 1.0.0.

**Fragments:** [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.help`](../../fragments/system.help), [`system.jobs`](../../fragments/system.jobs), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process).

**Opens on:** `org.statewalker.fsm-process/show-runs`, `org.statewalker.fsm-process/show-processes`.

**Hosts:** `node`, `workerd`, `cloudflare`, `cellb`, `bun`, `browser`.

**Application** `org.statewalker.app.process-examples`, "Process examples", version 1.0.0.

**Fragments:** [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.help`](../../fragments/system.help), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process).

**Opens on:** `org.statewalker.fsm-process/show-runs`, `org.statewalker.fsm-process/show-processes`.

**Setting defaults:** `org.statewalker.fsm-process/library` `"examples"`.
<!-- provides:end -->

Both applications are the workbench, its language and the fragment
[`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), which runs
statewalker-fsm's engine in its instance: the process library, the Start form, the runs and each
run as workbench views opened per member, each open request as a view of its addressee's
announced by a notification, the engine's acts granted by their level, and the debugger's panels
as workbench views. `processExamplesApp` (`org.statewalker.app.process-examples`)
sets the fragment's `library` setting to `examples`: fsm.process's example processes (Expense,
LeaveRequest, TeamPoll, Trip, Summarize, Triage, DocSite and the children they spawn), their agent
states played by their scripted stand-ins; DocSite's registered run is imported with `import-run`.
The page picks the application with `?app=`, and its header shows the running application's brand.

Each application's page opens on the runs and the process library.
`node scripts/run.ts screenshots` takes the views on the browser host at deviceScaleFactor 2:
[at start](tests/screenshots/1-start.png), [in use](tests/screenshots/2-in-use.png) (a review
started from its form, its run's view with the request),
[the debugger](tests/screenshots/3-debugger.png) (a running review's Run control) and
[at phone width](tests/screenshots/4-phone.png), and a run's request as a view of its own with
its notification, [on a desk](tests/screenshots/5-request.png) and
[on a phone](tests/screenshots/6-request-phone.png), and the Jobs list with a run that waits on a
person's answer, [on a desk](tests/screenshots/7-jobs.png) and
[on a phone](tests/screenshots/8-jobs-phone.png). Every view is a view object of the runtime, drawn
from its data model by the fragment's client half with the shadcn kit (the Start form from A2UI's
basic catalog). One known limit: the debugger's ten
panels open as tabs of one group, overflowing its tab strip.

## Requires

- Node 24 and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/processes.app^..." run build`.
- Per host of its tests: workerd and wrangler come with its dependencies (`workerd`,
  `cloudflare`: `wrangler dev` in local mode, nothing deployed); `bun` needs Bun on the `PATH`
  (or `BUN=/path`); `browser` and `screenshots` need Chromium, the machine's Chrome or
  Playwright's (`pnpm exec playwright-core install chromium`; `CHROME=/path` picks another).
- No model key: the example processes' agents are played by their scripted stand-ins.

## Use

```sh
pnpm --filter "@statewalker/processes.app^..." run build   # the packages it uses, from the root
cd apps/processes
pnpm build                 # workerd/ and web/build/
pnpm serve                 # its page, the app runtime in this process; `?app=org.statewalker.app.process-examples`: the examples
pnpm test                  # the application on the in-process host
node scripts/run.ts node   # its tests on a host: node, workerd, cloudflare, cellb, bun, browser
pnpm screenshots           # its views into tests/screenshots/
```

`pnpm serve [node|cellb|browser] [port]` serves its page for a person, on port 8080 unless given.
Each host also has a script of its own: `pnpm node`, `pnpm workerd`, `pnpm cloudflare`,
`pnpm cellb`, `pnpm bun`, `pnpm browser`.

## Test

- `tests/processes-app.test.ts`, `tests/process-examples.test.ts`, `tests/docsite.test.ts`: the
  ported tests below, in process.
- `tests/fsm-process.test.ts`: the fragment's views per principal and its acts by level.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.

The `tests/` files run on Node in the `ci` job. `node scripts/run.ts <host>` (the CI jobs
`processes (node)`, `processes (workerd)`, `processes (cellb)`, `processes (bun)`,
`processes (browser)` and `processes (cloudflare)`) runs the explorer's and the debugger's tests
([scripts/processes.ts](scripts/processes.ts)) through the host's edge and view hub, as alice and
with a writer and a reader, across a sleep, and the runs as jobs: listed with their runs'
statuses, and a writer's run cancelled from his Jobs list. On the browser host it first checks that each
application opens on its layout, then drives the page by clicks: the header naming the application
with its accent, the library, an empty title refused in the Start form, a run started, its request
approved in the run's view and the runs list following, another declined with a reason, Terminate
behind its AlertDialog, the runs kept across a reload; then Expense by clicks (its questions, a
receipt uploaded, the summary previewed, approved) and the debugger from View › Debugger (Steps
started paused, Step into, the Data panel following, then the paused run cancelled from Run
control and read-only within 2.4 s).
Screenshots go to `data/processes.png` and `data/processes-debugger.png`; a timed-out wait saves
one of its own and fails with the run's engine status, and the `processes (browser)` job uploads
`data/*.png` as an artifact when it fails.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 7 of 7: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.host`](../../packages/core.host), [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`devkit.app.node`](../../packages/devkit.app.node), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), [`system.help`](../../fragments/system.help), [`system.jobs`](../../fragments/system.jobs), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->

## What it does

- **Library.** Lists the processes and starts one from a form made from its parameters.
- **Requests.** Questions, files and approvals are answered in the page, or declined with a reason.
  A file is previewed; an ended run's files are downloaded as an archive.
- **Runs.** A run shows its active states, its history and its sub-processes, each with its own
  requests. It is kept across a reload, a restart and a sleep, and can be cancelled or terminated.
- **Debugger.** Start paused, step, move the cursor through the history, stop at breakpoints, watch
  and evaluate expressions, and restart from an earlier point as an alternative run.

The tests cover each of these: in process in
[tests/processes-app.test.ts](tests/processes-app.test.ts), on every host
(`node scripts/run.ts <host>`), and in the browser's page by clicks.
[tests/process-examples.test.ts](tests/process-examples.test.ts) runs each example to its end.

## Layout

```
application.ts          processesApp and processExamplesApp (the `examples` library set)
catalog.ts              what its hosts can run: the two applications, their fragments, their sidecars
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/; the application as devkit's hosts run it
scripts/run.ts          `<host>`: its tests on that host; `serve [node|cellb|browser] [port]`: its page;
                        `screenshots`: its views into tests/screenshots/
scripts/processes.ts    the explorer's and debugger's tests through a host's edge and view hub, and
                        the page driven by clicks
tests/                  the application on the in-process host
```
