# Processes

`processesApp` (`application.ts`, `org.statewalker.app.processes`) is statewalker-fsm's
`apps/fsm-process-explorer` and `apps/fsm-process-debugger` as one application on the platform
(statewalker/statewalker-root#792; one application, decided on #645 Q2): the workbench and the
fragment [org.statewalker.fsm-process](../../fragments/org.statewalker.fsm-process).
The fragment runs statewalker-fsm's engine (#785), and the debugger's panels are workbench views
(#786). `processExamplesApp` (`org.statewalker.app.process-examples`) is the same application on
the fragment's `examples` library set: fsm.process's example processes, their agents played by
their scripted stand-ins, and DocSite's registered run, imported with `import-run`.

Ported, on the fragment's engine and statewalker-fsm's apps' processes (and the fragment's own
`review` and `greet`), each test named after the one it ports: in process in
[tests/processes-app.test.ts](tests/processes-app.test.ts), on every host (`node scripts/run.ts
<host>`), and in the browser's page by clicks.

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
| debugger: cancels a live run; terminates a live run | ported |
| debugger: opens finished runs read-only, after a reload too; moves the cursor of a finished run with the commands, after a reload too | ported |
| debugger: shows a run's sub-processes in the run tree, and the picked one's data | ported (Trio) |
| debugger: groups a run's many sub-processes in the run tree and the timeline | ported (Crowd) |
| debugger: places each panel in a tab of its own, all following the picked state | ported (each panel a workbench view) |
| debugger: builds every control from the shared components (three tests) | out of scope: they test statewalker-fsm's own renderer; the fragment's panels are its own, on the shadcn kit (`tests/client.test.tsx`) |
| explorer and debugger: `examples.test.ts` (each example runs to its end, answered in the Requests panel) | ported in [tests/process-examples.test.ts](tests/process-examples.test.ts), on the examples application (the fragment's `examples` set; agents played by their scripted stand-ins); Triage on every host too |
| debugger: `docsite.test.ts` (DocSite's registered run: a breakpoint on a section's Draft, failed sections parked and retried, the publish approval, back on the timeline and restart) | ported in [tests/docsite.test.ts](tests/docsite.test.ts) (the registered run imported with `import-run`), in process; its "zooms the timeline, and no two labels on a row overlap" tests statewalker-fsm's own timeline renderer, not ported |

Moved out of `apps/platform-model` into a folder of its own by statewalker-platform#338: like
every application it is a configuration of fragments, its hosts and its tests.

```sh
pnpm --filter "@statewalker/processes.app^..." run build   # the packages it uses, from the root
cd apps/processes
pnpm serve            # its page, the app runtime in this process; `?app=org.statewalker.app.process-examples`: the examples
node scripts/run.ts node   # its tests on a host: node, workerd, cloudflare, cellb, bun, browser
pnpm test
```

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

## Its views

Each application's page opens on the views of its layout (`layout` in `application.ts`,
statewalker-platform#340): the runs and the process library. `node scripts/run.ts browser` checks
it for both before the tests, and `node scripts/run.ts screenshots` takes the views on the browser
host at deviceScaleFactor 2: [at start](tests/screenshots/1-start.png),
[in use](tests/screenshots/2-in-use.png) (a review started from its form, its run's view with the
request), [the debugger](tests/screenshots/3-debugger.png) (a running review's Run control) and
[at phone width](tests/screenshots/4-phone.png). Every view is a view object of the runtime, drawn
from its data model by the fragment's client half with the shadcn kit (the Start form from A2UI's
basic catalog). One gap is filed as statewalker/statewalker-platform#356: the debugger's ten
panels open as tabs of one group, overflowing its tab strip.

## What the tests show

`node scripts/run.ts <host>` (the CI jobs `processes (<host>)`) runs the explorer's and the
debugger's tests through the host's edge and view hub, as alice and with a writer and a reader,
across a sleep; then, on the browser host, the page by clicks: the header naming the application
with its accent, the library, an empty title refused in the Start form, a run started, its request
approved in the run's view and the runs list following, another declined with a reason, Terminate
behind its AlertDialog, the runs kept across a reload; then Expense by clicks (its questions, a
receipt uploaded, the summary previewed, approved) and the debugger from View › Debugger (Steps
started paused, Step into, the Data panel following). Screenshots go to `data/processes.png` and
`data/processes-debugger.png`.

- `tests/processes-app.test.ts`, `tests/process-examples.test.ts`, `tests/docsite.test.ts`: the
  ported tests above, in process.
- `tests/fsm-process.test.ts`: the fragment's views per principal and its acts by level (moved
  from apps/platform-model, where the runtime was the notes application with the fragment added).
- `tests/build.test.ts`: the build makes the Worker for each host and the page.
