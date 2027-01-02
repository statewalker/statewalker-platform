# @statewalker/fragment.workers

A project's own Worker, run where the project is edited: the module that its `wrangler.json` names
answers the project's preview, and its Durable Objects keep their data from one build to the next. Its
log and its errors point at the lines of the source.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.workers/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `state` | Worker: State | read | agent, mcp | `not-found` |
| `log` | Worker: Read the Log | read | agent, mcp | `not-found` |
| `clear-log` | Worker: Clear the Log | write |  | `not-found` |
| `restore-log` | Worker: Bring the Cleared Log Back | write |  | `not-found` |
| `erase-data` | Worker: Erase the Data of Its Durable Objects… | write |  | `not-found` |
| `set-variable` | Worker: Set a Variable or Secret… | write |  | `not-found`, `bad-name`, `still-locked` |
| `remove-variable` | Worker: Remove a Variable | write |  | `not-found` |
| `show` | Worker | read |  |  |

**View types**

`org.statewalker.workers/worker`

**Menu items and keys**

- View: Worker (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.build/project-template` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.workers/workers` | workspace | any |  |
| `org.statewalker.preview/source` | workspace | any |  |
| `org.statewalker.build/problem-source` | workspace | any |  |
| `org.statewalker.workers/releases` | workspace | any |  |
| `system.files/moves` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `fetch`, `answer`, `visit`, `alarm`, `objects`, `log`, `failing`, `clear`, `unclear`, `erase`, `variables`, `setVariable`, `removeVariable`, `use`, `forget`, `host`, `keyOf`, `moved`, `at`, `used`.
- Host bindings (its server part's context): `ctx.loader`.

**Requires**

`system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/projects` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

**A project with a Worker** has a `wrangler.json` or `wrangler.jsonc` whose `main` names a module. The
"Server bundle" builder bundles that module at each change, and the preview runs the new bundle at the
next request. The project is an ordinary one for `wrangler`: `npx wrangler dev` and
`npx wrangler deploy` run the same files.

- **What answers.** The files of the project's build come first, then those of `assets.directory`, then
  the Worker. `/about` is also `about.html` and `about/index.html`; with
  `"not_found_handling": "single-page-application"` a page that is not there is the `index.html`.
- **What the Worker gets:** its `vars`, the secrets of `.dev.vars`, its Durable Object namespaces, the
  binding of its `assets`, and `ctx.waitUntil`. `env` of `cloudflare:workers` has the same.
- **A Durable Object** has its SQLite and key-value storage, its alarm, its id and its name, methods called
  through its stub, and `fetch`. A new build starts it on the new code with the data it had. Its alarm
  comes with no page open; one that fails comes again, up to six times. The alarms of a project that is
  gone, or has no Worker any more, wait until its Worker is asked again.
- **The log** (`log`, and the view) has the last 1,000 lines: each request with its status and its time,
  what the console was told, and each error, with the file and the line.
- **Problems** shows the errors of the version that answers at their lines, and each setting of
  `wrangler.json` that has no effect here: KV, R2, D1, queues, workflows, cron triggers and others.
- **`erase-data`** erases what the Durable Objects of the project keep here, after a dialog that names
  them; the Worker starts anew, and an open preview loads again.
- **Variables** set here (`set-variable`, `remove-variable`, and the view) come before those of
  `wrangler.json` and `.dev.vars`. A secret's value is in the owner's vault: only the owner sets it, and a
  page of theirs has to be open with the vault unlocked when the Worker starts. An alarm that comes
  before that waits for it.

**Deployed** with `org.statewalker.deploy`, a release holds the Worker as it was built, and runs it with
Durable Objects, variables and a log of its own. It has none of the project's secrets: `state` names in
`unset` those of `.dev.vars` that are not set there yet.

**What it does not carry.** A request and an answer cross whole, so there is no WebSocket and no stream
without an end, and each has at most 25 MB. An answer takes at most 60 seconds.

**Who may do what.** Whoever may read the project opens its preview, and whoever may write in it sends it
more than `GET`, clears the log, sets variables and erases the data. An agent reads the state and the log, and sends
the Worker nothing; one held to a part of the project reads neither, since the Worker is made of all of it. A static file that a path rule hides from some who see the project is not served.

**Where it runs:** workerd, Cloudflare, and CellB, also in a browser tab. On CellB in Node or Bun a loaded
Worker can read the server's files and environment, so Workers are off there until the operator sets
`STATEWALKER_SCRIPTS=on`. Plain Node runs none. Where the host can't end a Worker (workerd, Cloudflare),
the code counts its steps, so a loop without an end fails and the server goes on.

A project whose folder is renamed or moved keeps its Durable Objects. An export of the runtime does not
hold their data, nor its variables.

## Requires

- `@statewalker/system.files` (`ProjectFiles`), `system.workbench` (the dialog) and `system.l10n`.
- The host's Worker Loader and the facets of a Durable Object (`ctx.loader`, `ctx.facets`). Installed at
  run time, a fragment has no facets, so an application includes this one in its build.
- Used where the application has them: `org.statewalker.build-bundle` builds the Worker,
  `org.statewalker.build` shows its problems, `org.statewalker.preview` shows what it answers,
  `org.statewalker.deploy` deploys it (`WorkerReleases`).

## Use

`wrangler.json`:

```json
{
  "main": "src/worker.ts",
  "durable_objects": { "bindings": [{ "name": "COUNTER", "class_name": "Counter" }] },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["Counter"] }]
}
```

`src/worker.ts`:

```ts
import { DurableObject } from "cloudflare:workers";

export class Counter extends DurableObject {
  async add() {
    const n = ((await this.ctx.storage.get<number>("n")) ?? 0) + 1;
    await this.ctx.storage.put("n", n);
    return n;
  }
}
export default {
  fetch: async (_: Request, env: Env) => new Response(`Visits: ${await env.COUNTER.getByName("all").add()}`),
};
```

```ts
import { ReadLog, ReadWorker } from "@statewalker/fragment.workers/api";

await app.run(ReadWorker, { project: "shop" });
// { main: "src/worker.ts", host: "on", missing: [], objects: [{ class: "Counter", name: "all", … }], … }
await app.run(ReadLog, { project: "shop" }); // { lines: [{ level: "request", text: "GET / 200 4 ms", … }] }
```

## Test

- `tests/worker.test.ts` (inside workerd): requests, Durable Objects over a new build, static files,
  alarms and their retries, those of a project that is gone or renamed, objects that call each other, work after the answer, a Worker that does not
  start or never ends, settings without effect, who is answered, a renamed project, variables and
  secrets, a whole web app, the view.
- `tests/sleep.test.ts`, `tests/locked.test.ts` (inside workerd): an alarm that wakes the instance, and one that
  waits for a locked secret.
- `tests/node.test.ts`: the settings and `.dev.vars` as they are read, and plain Node.
- `tests/hosts/run.ts <workerd|cellb|bun|cloudflare>`: the same on each host, over restarts.
- `tests/contract.test.ts`, `tests/l10n.test.ts`: the contract as data, and every text translated.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.build-bundle`](../org.statewalker.build-bundle), [`org.statewalker.preview`](../org.statewalker.preview), [`org.statewalker.scripts`](../org.statewalker.scripts), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.deploy`](../org.statewalker.deploy), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
