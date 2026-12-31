# @statewalker/fragment.notes-export

Adds an Export button to the Notes view: each export keeps the notes as they were, stamped with the version that made it, and an Exports view lists them. A long export runs as a job, in batches, which its starter follows and cancels. It shows how one fragment adds to another's view, how a fragment installed into a running runtime keeps its data when removed, and how a fragment's long work runs as a job on every host.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.notes-export/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `export` | Export Notes | write | agent, mcp |  |
| `export-slowly` | Export Notes as a Job | write | agent, mcp |  |
| `list` | List Exports | read | agent, mcp |  |
| `open` | Open Export | write |  | `not-found`, `no-project` |
| `show` | Exports | read |  |  |

**View types**

`org.statewalker.notes-export/exports`

**Menu items and keys**

- View: Exports (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.notes-export/exports` | workspace | any |  |
| `org.statewalker.notes/action` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `list`, `add`, `exportJob`.
- Host bindings (its server part's context): `ctx.workflows`.

**Requires**

`org.statewalker.notes/api` (adapter), `system.l10n/api` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

- An action on `org.statewalker.notes`' actions point (`NoteActions`), titled Export: the Notes view shows it as a button, which exports the notes and says "Exported N notes".
- `export` exports the notes now and answers `{ id, count, version }`; `list` answers `{ exports }`, oldest first, each with its id, time, version and notes. Both are agents' and MCP's tools. A reader of the runtime may list but not export.
- `export-slowly` exports the notes as a job of the caller's: what the old notes app's `export-slowly` did, on the platform's jobs. It answers `{ job }` at once. The job's Workflow (`src/workflow.ts`, declared by the server part as "export") takes the notes as they were when it started, `batch` at a time (1 to 100, 10 by default). Each batch is a step that logs "Notes 3 to 4 of 5" and reports its progress, and `delay_ms` (0 to 60000, none by default) is a pause between two batches; the runtime refuses a value out of range as `invalid-input`. A last step keeps the export once, named by the job's id, and logs "Exported N notes". The job's output is `{ id, count, version }`. A host that restarts runs the job again from its last completed step, so no batch runs twice. [`system.jobs`](../system.jobs) lists the job, follows its progress and log (a reader catches up from the last stamp it read) and cancels it: a pausing job ends at once, a running batch when it returns, and a job cancelled before its last step keeps its export keeps none (a cancel that comes while the export is being kept, a moment, is too late to undo it). Its title and log are in the interface language. A reader of the runtime may not start one.
- `show` opens the Exports view (in the View menu): one line per export ("N notes, version V, time"), an Export Now button, and an Export as a job button. That button starts an export job as the member who pressed it and opens their view of the job (system.jobs'). The view's tab is its view type's (title and icon). An export from any caller, the notes view's Export and an export job's last step alike, reloads the view: the server part announces `ExportsChanged`.
- The adapter `Exports` (`/api`): the exports and the export job, the only gateway to the server part, acting as each call's caller.
- The server part keeps the exports in the fragment's own instance, and starts an export job through `ctx.jobs`. Removing the fragment keeps them, so a reinstall finds them again. No client half.
- `open` keeps an export as a Markdown file of the project and opens it: the Exports view has a button for it on each line, and the message after an export too.

## Requires

- `@statewalker/fragment.notes` (`Notes` to read the notes, `NoteActions` to add its button).
- `@statewalker/system.l10n` (`L10n`) and the runtime's `Views`; a host that runs Workflows (every host does).
- `@statewalker/system.jobs`'s `OpenJob`, for the Exports view's Export as a job; without system.jobs in the runtime the job runs all the same. An application that offers export jobs includes system.jobs, so that people can follow and cancel them.
- `@statewalker/core.sdk` (with `./a2ui`; its contract in core.sdk's schema API, no schema library).

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import notesRuntime from "@statewalker/fragment.notes";
import { AddNote } from "@statewalker/fragment.notes/api";
import { server as notesServer } from "@statewalker/fragment.notes/server";
import exportRuntime from "@statewalker/fragment.notes-export";
import { ExportNotes, ExportSlowly, ListExports } from "@statewalker/fragment.notes-export/api";
import { server as exportServer } from "@statewalker/fragment.notes-export/server";
import jobs from "@statewalker/system.jobs";
import { CancelJob, GetJob } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

// each fragment's two halves are built and loaded apart: pair them (a host's loader does the same)
const notes = withServer(notesRuntime, notesServer);
const notesExport = withServer(exportRuntime, exportServer);
const app = await testApplication([l10n, workbench, jobs, notes, notesExport], { owner: "alice" });
await app.run(AddNote, { text: "buy bread" });
await app.run(ExportNotes); // { id: "e1", count: 1, version: "0.1.0" }
await app.run(ListExports); // { exports: [{ id: "e1", at, version: "0.1.0", notes: [{ text: "buy bread", … }] }] }

// the same as a job of alice's: a batch per step, a second between two
const { job } = await app.run(ExportSlowly, { batch: 1, delay_ms: 1000 });
await app.run(GetJob, { job }); // { status: "running", progress: { done: 1, total: 1 }, log: [{ stamp: 1, text: "Notes 1 to 1 of 1" }], … }
// later: { status: "complete", output: { id: "e2", count: 1, version: "0.1.0" }, … }
await app.run(CancelJob, { job }); // a job not yet ended stops: { status: "cancelled", … }
```

Its tests pair the halves by its package's entries and take its version from `package.json`: `await fragmentPackage(new URL("..", import.meta.url))` (`@statewalker/core.host.node/testing`); an application's catalog pairs them with `withServer(runtimeHalf, server, { version })` (`apps/notes/catalog.ts`). The version stamped on an export (`VERSION`, `0.1.0`) is the export's data, not the package's. An application includes it by listing `org.statewalker.notes-export` in its `Application.fragments`. The notes application does not: its runtime installs it from its catalog while running.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`, every command's title, output and descriptions, its tokens as plain data, its Workflow once its halves are paired, its view type's tab title and icon (no client half), and the runtime half standing alone, its contributions data.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `org.statewalker.notes` and the fragment, Node): an export keeps the notes as they were, stamped with its version, across a sleep; the Notes view offers Export and the Exports view lists what it made; a reader lists the exports but makes none.
- `tests/jobs.test.ts`, on the test application of `tests/app.ts` (the same with `system.jobs`, Node, its Workflows on workerd's engine): `export-slowly` exports in batches as its caller's job, with its progress, its log and its output, and a reader catches up from a stamp; a restart while it pauses runs no batch twice and keeps the notes it started with; a cancelled job keeps no export; its input is checked, and a reader may not start one; with no notes it ends with an empty export; the Exports view's Export as a job starts one as its member's, opens their view of it, and lists the export once it ends.
- `tests/l10n.test.ts`: the sidecar `org.statewalker.notes-export.l10n` has every text in French, German and Russian with its placeholders; in French, a job's title and log are French, and so is the notes view's Export message.
- `apps/notes/tests/notes-export.test.ts`: installed while the notes runtime runs, then removed (its action and commands go, its exports stay) and installed again.
- The notes application's scenario, step 18 (`apps/notes/scripts/scenario-export.ts`), on every host (Node, workerd, CellB on Node and Bun, the browser, Cloudflare): an export job across a restart, followed and cancelled through its commands.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.notes`](../org.statewalker.notes), [`system.files`](../system.files), [`system.jobs`](../system.jobs), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes).
<!-- layer:end -->
