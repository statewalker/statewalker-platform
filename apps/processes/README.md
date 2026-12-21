# Processes

Run and debug business processes built as state machines. Pick a process from the library, start
it from a form, answer its requests (questions, files, approvals), and step through a run in the
debugger with breakpoints, watches and a timeline. Each member's runs are also their jobs in the
Jobs views, where they follow and cancel them. A second application, Process examples, opens the
same views on a library of example processes.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.processes`, "Processes", version 1.0.0.

**Fragments:** [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.jobs`](../../fragments/system.jobs), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process).

**Opens on:** `org.statewalker.fsm-process/show-runs`, `org.statewalker.fsm-process/show-processes`.

**Hosts:** `browser`, `node`, `workerd`.

**Application** `org.statewalker.app.process-examples`, "Process examples", version 1.0.0.

**Fragments:** [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process).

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
basic catalog). One gap is filed as statewalker/statewalker-platform#356: the debugger's ten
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
statuses, and a writer's run cancelled from his Jobs list (statewalker/statewalker-root#885). On the browser host it first checks that each
application opens on its layout, then drives the page by clicks: the header naming the application
with its accent, the library, an empty title refused in the Start form, a run started, its request
approved in the run's view and the runs list following, another declined with a reason, Terminate
behind its AlertDialog, the runs kept across a reload; then Expense by clicks (its questions, a
receipt uploaded, the summary previewed, approved) and the debugger from View › Debugger (Steps
started paused, Step into, the Data panel following, then the paused run cancelled from Run
control and read-only within 2.4 s: statewalker/statewalker-fsm#391, on the page Worker).
Screenshots go to `data/processes.png` and `data/processes-debugger.png`; a timed-out wait saves
one of its own and fails with the run's engine status, and the `processes (browser)` job uploads
`data/*.png` as an artifact when it fails (#551).

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 8 of 8: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.app-runtime`](../../packages/core.app-runtime), [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.kernel`](../../packages/core.kernel), [`core.workbench.view-shadcn`](../../packages-react/core.workbench.view-shadcn), [`devkit.app-shell.node`](../../packages/devkit.app-shell.node), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), [`system.jobs`](../../fragments/system.jobs), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->

## Parity with statewalker-fsm's explorer and debugger

The application ports statewalker-fsm's `apps/fsm-process-explorer` and
`apps/fsm-process-debugger`. Their tests are ported on the fragment's engine and statewalker-fsm's
apps' processes (and the fragment's own `review` and `greet`), each named after the one it ports:
in process in [tests/processes-app.test.ts](tests/processes-app.test.ts), on every host
(`node scripts/run.ts <host>`), and in the browser's page by clicks.

| statewalker-fsm test | Here |
|---|---|
| explorer: lists the library and starts a process from a form generated from its parameter schema | ported (a required parameter refused) |
| explorer: answers requests of every kind: questions, files, approval, with a file preview | ported (Expense: its questions, a file refused then one uploaded, the summary previewed, approved; its files downloaded as a zip and a tar.gz archive) |
| explorer: downloads an ended run's files once its views are gone (a restart) | ported (the zip archive, after every object slept) |
| explorer: declines a request with a reason | ported (review and Expense) |
| explorer: shows a run's sub-processes, each with its own request to answer | ported (Pair) |
| explorer: shows a run in the graph view, its active state highlighted | ported as the run's model: its chart and the token's path (the page lists the active states; no graph is drawn) |
| explorer: terminates a run | ported (an owner's act; Terminate behind an AlertDialog) |
| explorer: keeps its runs across a reload | ported |
| explorer: resumes the runs left running by a restart, so their requests can be answered | ported (every object put to sleep) |
| explorer: keeps no git reflog in its run repositories; skips a run another tab advances (Web Locks) | out of scope: the browser page's own engine on OPFS (statewalker-fsm's libraries); here the engine is the fragment instance's, one per app runtime, its lock the instance |
| debugger: opens a definition without a run, its chart and no history; Start paused opens the run paused | ported |
| debugger: drives Run control at the live edge, and moves the cursor behind it | ported |
| debugger: goes live again from behind the edge, and runs the run to its end | ported |
| debugger: stops at a breakpoint, shows watches, and evaluates the console | ported |
| debugger: answers a run's request from the debugger, and the run goes on | ported (the request answered on the run's view) |
| debugger: downloads an instance's files as they were at a history entry | ported (the zip archive at each history entry) |
| debugger: reopens a run left waiting after its engine restarted, and the run goes on | ported |
| debugger: restarts from the cursor: the alternative run opens, live | ported |
| debugger: cancels a live run; terminates a live run | ported; the paused cancel by clicks on the browser host too (#551) |
| debugger: opens finished runs read-only, after a reload too; moves the cursor of a finished run with the commands, after a reload too | ported |
| debugger: shows a run's sub-processes in the run tree, and the picked one's data | ported (Trio) |
| debugger: groups a run's many sub-processes in the run tree and the timeline | ported (Crowd) |
| debugger: places each panel in a tab of its own, all following the picked state | ported (each panel a workbench view) |
| debugger: builds every control from the shared components (three tests) | out of scope: they test statewalker-fsm's own renderer; the fragment's panels are its own, on the shadcn kit (the fragment's [tests/client.test.tsx](../../fragments/org.statewalker.fsm-process/tests/client.test.tsx)) |
| explorer and debugger: `examples.test.ts` (each example runs to its end, answered in the Requests panel) | ported in [tests/process-examples.test.ts](tests/process-examples.test.ts), on the examples application (the fragment's `examples` set; agents played by their scripted stand-ins); Triage on every host too |
| debugger: `docsite.test.ts` (DocSite's registered run: a breakpoint on a section's Draft, failed sections parked and retried, the publish approval, back on the timeline and restart) | ported in [tests/docsite.test.ts](tests/docsite.test.ts) (the registered run imported with `import-run`), in process; its "zooms the timeline, and no two labels on a row overlap" tests statewalker-fsm's own timeline renderer, not ported |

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
