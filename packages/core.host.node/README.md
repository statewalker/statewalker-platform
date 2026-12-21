# @statewalker/core.host.node

Runs an app runtime inside one Node process, for development servers, quick runs and tests: the runtime's Durable Objects on CellB in this process (statewalker/statewalker-root#878), their storage in memory or in a data directory, alarms kept across a restart, answered through the platform's edge. It also gives the `node` files backend, which mounts a directory of the machine, and `testApplication`, which a fragment's own tests run it in.

## Provides

- `.`: `localHost(catalog, { debug, data, env, bindings })`: the app runtime's three Durable Object classes (`AppRuntimeDO`, `FragmentDO`, `ProfileDO`, over the cells of `@statewalker/core.app-runtime`) run by CellB in this process (`createProjectRuntime` over the Worker's configuration, unbundled), with the Worker's env (`RUNTIME` / `FRAGMENT` / `PROFILE` namespaces, every call CellB's RPC). It returns:
  - `fetch(request, peer?)`: the edge; `login(user)`: a token from the development issuer.
  - `connect(runtime, kind?)`: a connection to a runtime's view hub (or its `storage` or `events` connection) over a MessageChannel, unchecked; `connectWith(token, runtime, kind?)`: the same, with the token checked and admitted as the edge would.
  - `api(kind, name, method, ...args)`: a Durable Object called directly, for tests; `env`.
  - The host also has the archive store (`STORE`, one object `host`, statewalker-root#980): its runtimes install fragments from it as on the Worker hosts.
  - `sleep()`: every idle object evicted as workerd evicts it (its writes committed, its instance dropped; the next call wakes it from storage); `alarms()` and `runAlarms(now?)`: the alarms of runtimes and of fragment instances (`ctx.alarm`), which CellB also fires by itself when they come.
  - `disk("<kind>:<name>")`: an object's SQL storage, for tests that look under the cells; `close()`: the host stops, its data directory stays.
  - Fragments' Workflows (`bindings.workflows`, statewalker/statewalker-root#879) run on CellB's Workflows engine, workerd's own: the Worker's configuration declares one Workflow per (fragment, name), its entrypoint `FragmentWorkflow`, and each fragment's server methods get its own as `ctx.workflows.<name>`. The runtime is up once CellB has loaded that engine: every call waits for it (`ready`), and `env` holds the variables until then.
  - `bindings`: the host bindings it gives the fragments that declare them (core.kernel `HostBindings`); none by default, as the in-process host has no Worker Loader of its own.
  - Each object's storage is CellB's `ctx.storage` (node:sqlite): in memory by default, or with `data` one file per object in that directory, so a host started again over it has every profile, mount, runtime and instance, and fires their alarms.
- `./testing`: `testApplication(fragments, { owner, settings, offered, messages })`, a fragment's test application: a minimal application of the given fragments (the one under test and what it requires) in an app runtime of this host, driven through the edge as its owner (`call`, `run`) or as another user it is shared with (`callAs`, `runAs`), with `connect(user)` (a member's subscriber connection) and `sleep()`; and `fragmentPackage(dir)`, a fragment package's runtime half (`.`) and server part (`./server`) paired by its entries, with its `package.json` version.
- `./backends`: importing it registers the `node` files backend, a Mount in a directory of the machine (`{ backend: "node", root: "/abs/dir" }`), and its watcher: `fs.watch` over the directory, recursive, reporting the paths changed outside the runtime in batches (`WATCH_BATCH_MS`). The host itself registers no fragment's backend.

## Requires

- `@statewalker/core.app-runtime` (the cells), `@statewalker/core.app-runtime/edge` (its `fetch`), `@statewalker/core.kernel` (`Catalog`), `@statewalker/core.app-runtime/access` and `@statewalker/webrun-biscuit` (the gateway's keys).
- `@statewalker/cellb` (the Durable Objects' runtime, its node:sqlite storage and its Workflows engine), `@statewalker/webrun-files-mem` (the project's files CellB keeps), `@statewalker/db-sqlite-do` (the storage's type) and `@statewalker/webrun-files-node` (the `node` backend).
- Node with `node:sqlite`.

## Use

```ts
import { command, commandToken, defineFragment } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { testApplication } from "@statewalker/core.host.node/testing";

const Echo = commandToken("org.example.echo/echo", {
  title: "Echo",
  input: s.object({ text: s.string() }),
  output: s.string(),
});
const echo = defineFragment({
  id: "org.example.echo",
  contributes: [command(Echo, async (_ctx, { text }) => `echo: ${text}`)],
});

const app = await testApplication([echo]);
await app.run(Echo, { text: "hi" }); // "echo: hi"
```

An application's `src/hosts/entry-node.ts` and its tests start the host itself with `localHost(catalog)` after importing `@statewalker/core.host.node/backends`.

## Test

Node, `pnpm test`; most of the applications' tests run on this host too.

- `tests/local-host.test.ts`: a runtime is created and runs a command through the edge, and `sleep` keeps its state; `./backends` registers only the node backend; a fragment instance's alarm wakes it after an eviction, fires by itself, and, set before a restart of the host over its data directory, fires after it (statewalker/statewalker-root#878); a server half keeps tables of its own in its own SQL storage.
- `tests/brand-name.test.ts`: the runtime's card carries its application's brand title, and its MCP server's `serverInfo` (in `server/discover`'s `_meta`) the application's id, that title and its version (statewalker/statewalker-root#917).
- `tests/workflows.test.ts` (statewalker/statewalker-root#879): a test fragment starts its Workflow through `ctx.workflows` and follows it to the end (a step, a sleep, a step, an event); a restart of the host over its data directory mid-run resumes it from its last completed step; another app runtime, or another fragment, gets, signals or terminates none of its instances.
- `tests/testing.test.ts`: a test application runs only the fragments it is given, through their commands, and keeps its data across a sleep.
- `tests/instance-events.test.ts`: an instance's `ctx.emit` reaches `f.on`; a file written outside a `node` storage is reported by its watcher; a backend with no watcher answers undefined; `proposeInstall` records proposals until the owner installs or blocks them.
- `tests/agent-exposure.test.ts`, `tests/agent-rules.test.ts`: an agent's token runs only the commands exposed to agents, at the entry and in process; a fragment's default hides `.git` from agents, the owner's rule for agents grants it, and an agent never administers the runtime.
- `tests/tool-input.test.ts`: a tool's questions as input requests (statewalker/statewalker-root#921): a question ends the run with the questions and a sealed state, and the answers with the state complete it; the state carries earlier answers; unasked answers are ignored; a forged, foreign (another tool, other arguments, another user), expired or already used state is refused (one approval, one write); the workspace's `AgentGate` asks its approval first and refuses on a decline.
- `tests/wire.test.ts` (statewalker/statewalker-root#1006): typed results and error envelopes through the edge: the OpenAPI document gives each http-exposed command its `200`, `400`, `403`, `422` and `500`, and each failure the runtime answers (a refused input, a declared error, an undeclared throw) validates against its own operation's schema; the JSON API answers `{ error: { code, message, data? } }`; MCP tools carry their `title`, `outputSchema` and codes, results are `structuredContent`, failures `isError` with their code, all valid against the MCP 2026-07-28 schema; `testApplication` throws a `CommandFailure` with `code` and `data`.
- `tests/standard-schema.test.ts` (statewalker/statewalker-root#1031): a command written in Valibot is checked by Valibot (its own words, its JSON unchanged), its declared error's data and its result too; an async input schema is awaited; stored state declared in Valibot refuses a bad `put` in the instance and keeps what it stored across a sleep.
- `tests/member.test.ts`: `RuntimeApi.member` gives a member's level as the access list holds it now (changed, taken back, or through a team the member's latest token named), and `Access.ofMember` gives their path rules, for URIs of any scheme.
- `tests/in-process-runs.test.ts`: a command run in process for a caller passes the entry's checks: the caller's level, the URIs it names, its reply redacted, a narrowed token's checks, a peer's grant one hop in.
- `tests/mounts-config.test.ts`, `tests/mount-settings.test.ts`: a runtime's mounts and declared projects, a mount's settings, a moved mount, and the format-1 shapes that still read.
- `tests/settings-renamed.test.ts`, `tests/revoked-pruned.test.ts`, `tests/host-index-backfill.test.ts`: a renamed setting keeps its values; revoked ids of expired tokens are pruned; a runtime made before the profile index lists itself when it wakes.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Hosts**, layer 4 of 8: where the runtime runs: Node in process, workerd, Cloudflare and CellB, the browser.

- Builds on: [`core.app-runtime`](../core.app-runtime), [`core.kernel`](../core.kernel).
- Used by: [`devkit.app-shell.node`](../devkit.app-shell.node), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
