# @statewalker/core.app-runtime

The app runtime that every host runs: the runtime, fragment-instance and profile cells (Durable Objects on every host), the RPC each kind of cell answers, the runtime's view hub on `@statewalker/webrun-views`, who may do what on a runtime (`./access`) and the one HTTP entry every host answers through (`./edge`). A host constructs the cells, gives them storage and passes its requests to the edge; this package holds no host code.

## Provides

- `.`: the cells `RuntimeCell`, `FragmentCell`, `ProfileCell` and their `Env` (`CellNamespace`, `CellStub`). A fragment instance's `alarm()` is its host's alarm, set through `ctx.alarm` (`AlarmPort`).
- Keyed fragment instances (statewalker/statewalker-root#954): one `FragmentCell` class serves a fragment's main instance and its keyed ones (`<app runtime>/<fragment id>:<key>`, core.kernel `instanceName`), the key the last argument of `invoke`; a host gives the cell its namespace of fragment instances (`FragmentCell`'s last constructor argument) for `ctx.instances`. A keyed instance registers in its main one before its first call runs (`instanceAdd`); the main one lists them (`instanceKeys`), deletes one (`instanceDelete`: its purge, then its key) and, on its own purge, purges every registered key first. `exportRuntime({ data: true })` adds each keyed instance's `export` under `<fragment id>:<key>`, after its main one's, and `importRuntime` gives them back to the same keys. A keyed instance's alarm runs `alarm` with its key. Tested in core.host.node's `tests/keyed-instances.test.ts` (CellB) and core.host.workerd's (workerd).
- The runtime's public methods include, besides the JSON API, `httpCommand` and `httpRoute` (a command over HTTP), `forward` (a request to a server half's `fetch`) and `openapi` (its OpenAPI document, filtered by the authorizer to what the caller may call), all reached through `entry`. Its internal `instanceEvent` delivers a fragment instance's `ctx.emit` to the fragment's listeners (`f.on`); its `proposeInstall` records the fragments proposed to the owner (`describe().proposals`) until `install` or a `block` consent clears them.
- The runtime's `tool(name, args, caller, input?)` (MCP's `tools/call`, statewalker/statewalker-root#921, `tool-input.ts`): the arguments are checked, the workspace's `AgentGate` passes the call, then the command runs; it answers `{ result }`. With `input` (a caller that answers questions in band), the call runs with `CommandScope.ask`: a question with no answer yet ends the run, answering `{ asks, state }`; called again with `{ answers, state }`, the run starts over and the answered questions get their answers. The state carries the answers so far; it is sealed (HMAC-SHA-256, under a key the runtime keeps), bound to the caller's user and agent, the tool and a digest of its arguments, lives ten minutes, is used once (a random nonce, recorded as spent when a round opens it: one approval runs its write once), and admits answers only to the questions it asked; a state that fails any of these, or is used again, is a 400. Tested in core.host.node's `tests/tool-input.test.ts`.
<<<<<<< HEAD
- How a command runs (statewalker/statewalker-root#1005, `command-checks.ts`), on every path: the JSON API, MCP, an http-exposed command, a view's action and a command run by another. The runtime's registry (`CheckedRegistry`) checks the input against the token's `input` before `run`. A refused input is `invalid-input`, with `data.problems: [{ at, message }]`, each problem told by its property's `description` under the runtime's text `error.invalid-input`. A declared error (`fail(Token, code, data)`, its data fitting the code's schema) is answered `{ code, message, data }`, its message the fragment's `error.<code>` text, the schema's `description` by default. Anything else is `internal`: the runtime's `error.internal` text, the details only in the log. The result is checked against `output`, and a mismatch is `internal`, logged. A nested command's failure keeps its code only if the outer command declares it with a schema its data fits. `entry` answers a failure with its status (400, 422 or 500), its message and the failure itself (`failure`). The runtime's own texts are in namespace `runtime`, in English (`RUNTIME_MESSAGES`); language packs translate them. A refusal (`AuthError`, a bad request) passes as it is. A command of the old declaration API (no `output`, no `errors`) keeps its own thrown errors until its fragment migrates. The validator runs only here: no server part bundles it. Tested in core.host.node's `tests/command-checks.test.ts`.
- The archive store and repository versions (statewalker/statewalker-root#980, `archive-store.ts`; ADR generic-fragment-do-and-run-time-loaded-code point 5). `ArchiveStoreCell` is one object per host (`Env.STORE`, named `host`, optional): fragment archives, as the devkit's `buildFragmentArchive` writes them (`StoredArchive`: `ArchiveManifest` and its modules), kept by fragment id and content hash (`archiveHash`). An upload is checked: each half's module is there and its SHA-256 matches its hash. It knows which app runtimes use each archive (`use`, `release`), so removing one a runtime has installed is refused, naming the runtimes. The runtime configuration gains a host-written `resolved` section (fragment id → `{ version, archive }`), an optional field of format 2, so the previous release reads the document and ignores it; its set is the runtime's **repository version** (`describe().repository`, `repositoryVersion`; `""` for none, the compiled-in catalog alone). `install` resolves a fragment that has archives in the store to its newest one (semver order, a prerelease before its release); `upgradeFragment(id, hash?)` moves it to another; `remove`, and a removed runtime's purge, release it. Each awaits the store before changing the configuration in one step, so concurrent changes are kept. Consent and resolution are unchanged. Without a runtime supervisor the code comes from the host's catalog: an archive of a fragment the catalog lacks is refused at install. The store is reached through the runtime's `archives`, `uploadArchive` and `removeArchive` (owner only). Until statewalker/statewalker-root#967 decides who publishes, the store has a scope per owner: a runtime resolves, lists and removes only its own owner's uploads. Tested in core.host.node's `tests/archive-store.test.ts`, and on workerd and CellB on Node in the devkit's.
- A supervised runtime (statewalker/statewalker-root#982, ADR generic-fragment-do-and-run-time-loaded-code point 3): its host loads its code per repository version (core.host.workerd `runtimeSupervisor`) and gives `RuntimeCell` a `RepositoryPort` (`reload(repository)`, the runtime's owner and resolved section). Then `install` takes a fragment found only in the store. Its code is not in the runtime's yet, so the change waits for the next code: the configuration is kept aside and the supervisor asked to `reload`. On the new code the supervisor calls `settle`, which commits it, or, if it doesn't fit (a requirement nothing meets), releases the archive, asks for the previous code back and fails the install. `upgradeFragment` goes the same way, and `remove` and a compiled-in fragment installed from an archive ask for the new code once committed. `install` also takes a list of ids: those found only in the store become one change, one repository version. A command of a fragment removed from the runtime fails as `contribution-removed` (a `CommandFailure` naming the fragment), not as an unknown command. `supervision()` (a debug method) is answered by the supervisor; an unsupervised runtime answers `{ supervised: false }`.
=======
- How a command runs (statewalker/statewalker-root#1005, `command-checks.ts`), on every path: the JSON API, MCP, an http-exposed command, a view's action and a command run by another. The runtime's registry (`CheckedRegistry`) checks the input against the token's `input` before `run`, with that schema's own `~standard.validate` (a kernel schema's, a Valibot schema's; an async one awaited; statewalker/statewalker-root#1031). A refused input is `invalid-input`, with `data.problems: [{ at, message }]`, each problem told by its property's `description` under the runtime's text `error.invalid-input`. A declared error (`fail(Token, code, data)`, its data fitting the code's schema) is answered `{ code, message, data }`, its message the fragment's `error.<code>` text, the schema's `description` by default. Anything else is `internal`: the runtime's `error.internal` text, the details only in the log. The result is checked against `output`, and a mismatch is `internal`, logged. A nested command's failure keeps its code only if the outer command declares it with a schema its data fits. `entry` answers a failure with its status (400, 422 or 500), its message and the failure itself (`failure`). The runtime's own texts are in namespace `runtime`, in English (`RUNTIME_MESSAGES`); language packs translate them. A refusal (`AuthError`, a bad request) passes as it is. A command of the old declaration API (no `output`, no `errors`) keeps its own thrown errors until its fragment migrates. The validator runs only here: no server part bundles it. Tested in core.host.node's `tests/command-checks.test.ts`.
- The archive store and repository versions (statewalker/statewalker-root#980, `archive-store.ts`; ADR generic-fragment-do-and-run-time-loaded-code point 5). `ArchiveStoreCell` is one object per host (`Env.STORE`, named `host`, optional): fragment archives, as the devkit's `buildFragmentArchive` writes them (`StoredArchive`: `ArchiveManifest` and its modules), kept by fragment id and content hash (`archiveHash`). An upload is checked: each half's module is there and its SHA-256 matches its hash. It knows which app runtimes use each archive (`use`, `release`), so removing one a runtime has installed is refused, naming the runtimes. The runtime configuration gains a host-written `resolved` section (fragment id → `{ version, archive }`), an optional field of format 2, so the previous release reads the document and ignores it; its set is the runtime's **repository version** (`describe().repository`, `repositoryVersion`; `""` for none, the compiled-in catalog alone). `install` resolves a fragment that has archives in the store to its newest one (semver order, a prerelease before its release); `upgradeFragment(id, hash?)` moves it to another; `remove`, and a removed runtime's purge, release it. Each awaits the store before changing the configuration in one step, so concurrent changes are kept. Consent and resolution are unchanged. Until the runtime supervisor (statewalker/statewalker-root#982), the code still comes from the host's catalog: an archive of a fragment the catalog lacks is refused at install. The store is reached through the runtime's `archives`, `uploadArchive` and `removeArchive` (owner only). Until statewalker/statewalker-root#967 decides who publishes, the store has a scope per owner: a runtime resolves, lists and removes only its own owner's uploads. Tested in core.host.node's `tests/archive-store.test.ts`, and on workerd and CellB on Node in the devkit's.
>>>>>>> origin/main
- `.`: the RPC: `dispatch`, `METHODS`, `isKind`, `isPublic`, `runtimePrefix` and `runtimeRoute` (a runtime's one prefix, `/runtimes/<user>/<name>/`), `apiPath`, `contentPath`, `connectionPath`, `connectionOf` (`<prefix>/ws/<kind>`, or the old `/ws/<kind>/<runtime>`).
- `.`: the view hub `RuntimeViews`; the registry of files backends, which open a Mount's storage (`registerFilesBackend`, `filesBackends`, `openFiles`; the built-in `sqlite` backend keeps files in the cell's own database), and of their watchers (`registerFilesWatcher`, `filesWatchers`, `watchFiles`: what a fragment instance's `ctx.watch` uses); `PageFilesHub` (storages only the page holds), `sqlKv`, `dropTables`.
- `./page`: the page's end of its storage connection, without the cells: `servePageFiles`, `socketPort`, `runtimePrefix`, `apiPath`, `contentPath`, `connectionPath`, `VaultResponder`.
- `.`: fragments' Workflows (statewalker/statewalker-root#879): `fragmentWorkflowClasses(catalog, Base, fragmentsOf)`, the entrypoint classes a host's Worker exports, one per Workflow of the catalog by its name (`workflowClassOf`), each extending the host's `Base` (`cloudflare:workers`' WorkflowEntrypoint, or none); a run (`runFragmentWorkflow`) opens the event's envelope (whose instance it is, checked against the class's own Workflow) and runs the class its fragment declares, with a `WorkflowEnv` (its app runtime, and its fragment's own server methods on that runtime's instance). `workflowBindings(catalog, env)`: the catalog's Workflow bindings a Worker's env holds, for its fragment cells.
- The jobs (statewalker/statewalker-root#880, `jobs.ts`): the runtime cell's job index (`_jobs`) behind the `Jobs` adapter (starter and admins see and cancel; an agent sees its user's jobs and cancels only its own); a fragment instance keeps each job's own record (who started it, its title, its Workflow, where it stands), progress, stamped log lines and result (`_job`, `_job_log`) and starts its jobs (`ctx.jobs`); the index takes a job's start and reports as a nudge naming the job and reads it back from that instance, refusing a fragment the runtime does not run or an id its instance never started; a run started as a job goes through `jobRun`: `env.job`, a recorded cancel polled while a step runs (its abort signal), no step started once cancelled, a wait on a person (`job.waitOn`) kept by the instance and the index (`waits_on`, added to a table made before it) until the wait returns or the job ends (kept while the engine rests the run until the answer), how it ended told to the index. Tested in `tests/job-waits.test.ts`. A waiting job cancelled is terminated at once. A job's run reaches its fragment's runtime steps (`env.runtime`, `Fragment.steps`, statewalker/statewalker-root#882) through its instance (`jobStep`, refused for a job it never started) and the runtime cell (`jobStep`: the index's job, of that fragment, not ended), run as the job's starter: a caller handle held in memory for that step (`#stepCallers`, resolved as a member on every use, failing closed), none for a job of the runtime's own.
- A fragment's own jobs (statewalker/statewalker-root#885, `JobSources` in `jobs.ts`): a fragment whose jobs are not its Workflows (an FSM process run) provides them from its runtime half's `start` (`Jobs.provide(source)`, removed with the workspace that ran it). The `Jobs` adapter lists them beside the index's, newest first, each named `<fragment>:<id>`; reads and cancels one through its source, as the caller, after the same rules as the index's on the starter and agent the source answers (a 404 for a job the caller does not see, a 403 for one they may not cancel; an ended one stays as it ended); its listeners hear the sources' changes too. A fragment provides only its own jobs, during its own `start` (the runtime knows which fragment starts; any other provide is refused), and a source's answer for another id than the one asked is taken as none. A source that fails to list is logged and left out. Tested in `tests/job-sources.test.ts`, and through the Jobs commands in system.jobs' `tests/sources.test.ts`.
- `./testing`: `flowsFragment(id)` and `flowsTokens(id)`, a test fragment with a Workflow (a step, a sleep, a step, an event, each step counted in the instance) and the commands that drive it through `ctx.workflows`, for the hosts' Workflows tests.
- `./testing`: `Subscriber`, a test client of the view hub.

### `./access`: tokens and the authorizer

Who may do what on an app runtime: Biscuit session tokens that the edge mints and their holders can narrow, the authorizer that decides one request against them, and path rules that hide or narrow parts of a mount for some users or for agents. The edge and the cells both use it. It was `@statewalker/core.access` (statewalker/statewalker-root#948). It imports only `@statewalker/webrun-biscuit`, never the rest of the package (`tests/layering.test.ts`).

- Tokens: `issueToken`, `attenuate`, `asAgent`, `bearer` (from the `Authorization` header, else `?token=`), `verifyToken`, `revocationId` and `revocationOf` (the id with the time the token expires), `hex`, `AuthError`.
- Agents: `asAgent(token, name)` adds `agent(<name>)` in a later block, which `verifyToken` reports as `agent`. Such a token runs only the commands exposed to agents (`expose` naming "agent"): `authorized` refuses any other with a 403, at the runtime's entry and in process alike.
- Decisions: `authorize` (the user; 401 if the token is missing, forged, expired or revoked, 403 if refused), `authorized` (the user with the token's teams and agent) and `authorizeProfileWrite` (only the owner's own token writes their profile). The facts of one request are a `Facts`.
- Roles and teams: `levelOf`, `roleOf`, `memberLevel`. The access list names users and teams by role: owner (`admin`), editor (`write`), viewer (`read`).
- Path rules: `PathRule` (a URI or a glob, `hidden` / `read` / `write`, for a user or team, a role, everyone, or agents only with `agent: true`) and `pathAccess(rules, subject, defaults?)`. The owner's rules come first, then those for agents, never above the user, then the fragments' defaults, which only narrow; an owner's rule of the same audience that names the defaulted path, or something under it, sets a default aside. `resourceOf` gives the one spelling of a URI the rules compare (a view URI's resource).
- `redact(value, visible)` and `urisIn(value)`: the safety net over what leaves the app runtime. Hidden URIs are dropped from lists and nulled in fields.
- `covers(rules, defaults, from, to)`: whether whoever may read something under `to` may read `from` too, for every subject. It is conservative; the runtime uses it to decide what its own work may copy from a source into an output folder.

A session token says who its user is and when it expires. Its holder can narrow it with more blocks (an agent's token, a peer's grant); a later block adds checks but never rights, because the authorizer trusts only the first block and its own facts. A token's first block may name its user's teams; a team claimed in a later block counts for nothing. Path rules narrow a level under a path, never widen it; the most specific rule naming the principal wins. Every value goes into the Datalog as a parameter, never into its text.

### `./edge`: the one HTTP entry

It checks the caller's token, routes requests to an app runtime's public methods, content, WebSockets, MCP server, HTTP commands and fragments' server halves, and serves sign-in for development. It uses only the Fetch API, so the same edge runs on Node, on workerd and in the browser. It was `@statewalker/core.edge` (statewalker/statewalker-root#948). It imports `./access` and the main entry only, and nothing else in the package imports it (`tests/layering.test.ts`).

`edge(request, env, peer?)`, the entry's only export. Everything of app runtime `<user>/<name>` is under its one prefix, `/runtimes/<user>/<name>/`:

- `POST api/<method>` `{ args }`: the runtime's public methods only. `GET` / `PUT content?uri=…`: a resource's bytes. `POST attach`.
- `ws/runtime`, `ws/events`, `ws/storage`: the WebSocket upgrades.
- `POST mcp`: the runtime's `mcp`-exposed commands as an MCP server speaking [MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28) (`src/mcp.ts`, reached only through `edge`; statewalker/statewalker-root#921). Its core is stateless: no `initialize` (a 2025 client is told the versions spoken here); each request carries its protocol version and the client's capabilities in `_meta`, and its version, method and tool name in the `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` headers. It answers `server/discover`, `tools/list` and `tools/call`. Every result names the server in `_meta`: the runtime's application (its id, title and version, from the runtime's `card`), never the platform (statewalker/statewalker-root#917). A tool's questions (`ask-user`, an approval under Ask) come back to a client that declares elicitation as an `input_required` result, each an `elicitation/create` form, with the runtime's sealed `requestState`; the client's retry brings the answers back. Each tool has its token's `title`, an `outputSchema` (its output; a non-object one wrapped as `{ result }`) and its declared error codes in its description; a result is `structuredContent` too, and a failure is `isError` with its message as text and `structuredContent: { code, data }` (statewalker/statewalker-root#1006).
- `POST commands/<id>`: a command exposed to `"http"`, its arguments the body; the reply is `{ value }`. `<method> http/<fragment id>/<path>`: a command's declared route (`http: { method, path }`), its arguments the path's parameters, the query's and the body's; the reply is the value. Both run through the runtime's `entry`, as the JSON API does.
- `<method> fragments/<id>/<path>`: the request, as data and without `Authorization` or `Cookie`, to fragment `<id>`'s server half (its `fetch`). The runtime authorizes it first (read for a GET or a HEAD, write otherwise); the server half's `{ status, headers, body }` is the response.
- `GET .well-known/openapi.json`: the runtime's OpenAPI document, filtered by the runtime to what the caller may call. Each http-exposed command's operation has its input as the request body and its responses: `200` its output, `400` `invalid-input`, `422` `oneOf` its declared errors' envelopes, `500` `internal`, `403` for access.

Outside the prefix: `GET /.well-known/host.json` (the host's bindings and limits, the runtimes' routes and how to sign in; with a valid token, who the caller is and the runtimes they may reach, each as its `card` `{ id, title, app, links }`; over a peer, only what crosses peers), `POST /auth/dev-login` (only when `AUTH_DEV` is `"1"`) and `POST /debug/<kind>/<method>` (only when `DEBUG_API` is `"1"`).

A request for a runtime is resolved to its route, then checked once, the same way for every route and on every host: no token, a forged or an expired one is a 401. The app runtime then authorizes the request with its path rules (403, or 404 for a hidden resource). No WebSocket crosses peers.

Every failure is answered `{ error: { code, message, data? } }` (ADR fragment-declaration-api, point 10; statewalker/statewalker-root#1006). A command's failure keeps its code and status: `invalid-input` 400 (`data.problems: [{ at, message }]`), a code its token declares 422 (with its data), `internal` 500 (a code it does not declare is `internal` too, its details logged). A refusal has the code of its status: `bad-request` 400, `unauthenticated` 401, `forbidden` 403, `not-found` 404, `method-not-allowed` 405; anything thrown is `internal`. core.kernel's `failureOf(body, status)` turns such a reply into a `CommandFailure` with `code`, `data` and `status`, as `testApplication`, the devkit's clients and the page throw it.

The old routes still answer as aliases for one release: `POST /api/runtime/<method>` `{ name, args }`, `GET` / `PUT /api/runtime/content?name=…&uri=…`, `/ws/<kind>/<name>`, `POST /mcp/<user>/<name>`.

`./edge/peer`: a proven peer on a Worker host, whose `fetch(request, env)` takes no `peer` argument. The host's mesh server attests the peer HTTPeers proved with `attestPeer(request, peer, secret)`: the header `x-statewalker-peer` (`PEER_HEADER`) carries the peer, an expiry (`PEER_ATTESTATION_TTL`, 30 s) and an HMAC-SHA256 under the gateway's secret key (`AUTH_SECRET_KEY`, which only the host and its Worker hold) over its own context (`PEER_ATTESTATION_CONTEXT`, so no other signature of that key verifies as one, nor the reverse), the peer, the expiry, the method and the path with its query. `attestedPeer(request, secret)` reads it back. `edge` takes the peer from a valid attestation (an in-process `peer` argument wins), strips the header from every request, and answers 401 to one that does not hold: a request from outside cannot claim a peer.

## Requires

- `@statewalker/core.kernel` (the model, `./a2ui` surfaces).
- `@statewalker/webrun-biscuit`: [Biscuit](https://www.biscuitsec.org/) tokens and Datalog, for `./access`.
- `@statewalker/db-sqlite-do` (Durable Object SQL storage), `@statewalker/webrun-files`, `webrun-files-rpc` and `webrun-files-sqlite` (mounts' files), `@statewalker/webrun-views` (the view hub).
- The Fetch API (`Request`, `Response`) and Web Crypto, for `./edge`: any host.
- A host that gives each cell a Durable Object storage: `@statewalker/core.host.node`, `@statewalker/core.host.workerd`, `@statewalker/core.host.browser`, or CellB.

## Use

```ts
import { registerFilesBackend, runtimePrefix } from "@statewalker/core.app-runtime";
import { NodeFilesApi } from "@statewalker/webrun-files-node";

// a Mount declared as { backend: "node", root: "/abs/dir" } opens this
registerFilesBackend("node", ({ root }) => {
  if (!root) throw new Error('The "node" backend needs a root directory');
  return new NodeFilesApi({ rootDir: root });
});

runtimePrefix("alice/files"); // "/runtimes/alice/files"
```

This is how `@statewalker/core.host.node` adds its backend. A host constructs the cells and answers their calls with `dispatch`; the page imports `@statewalker/core.app-runtime/page` for its storage connection.

Tokens and decisions, with `./access`:

```ts
import { asAgent, authorize, bearer, issueToken, pathAccess } from "@statewalker/core.app-runtime/access";

const token = issueToken(secretKeyHex, "alice"); // at the edge, signed with the root key
const agent = asAgent(token, "assistant"); // runs only commands exposed to agents

// in the app runtime: the facts of one request, deny by default
const user = authorize(bearer(request), publicKeyHex, {
  runtime: "alice/notes",
  owner: "alice",
  operation: "run",
  needs: "read",
  command: { id: "system.files/read", access: "read", expose: ["agent"] },
  rights: { bob: "read" },
});

const access = pathAccess([{ path: "resource://notes/private", mode: "hidden", role: "viewer" }], {
  user: "bob",
  level: "read",
});
access("resource+html://notes/private/plan.md"); // "hidden"
```

A host passes every request, with its `Env`, to `./edge`:

```ts
import { edge } from "@statewalker/core.app-runtime/edge";

// env: the RUNTIME, FRAGMENT and PROFILE namespaces, AUTH_PUBLIC_KEY, AUTH_SECRET_KEY
const res = await edge(
  new Request("http://local/runtimes/alice/files/api/run", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ args: ["system.files/list", { uri: "resource://notes" }] }),
  }),
  env,
);
```

`fetch: (request, env) => edge(request, env)`: `@statewalker/core.host.workerd`'s Worker and `@statewalker/core.host.node`'s `localHost` do so; `system.peers` attests peers with `@statewalker/core.app-runtime/edge/peer`.

## Test

Node only, `pnpm test`:

- `tests/views.test.ts`: the view hub. One object is one surface on every connection; a write from one connection reaches the others; the app's values are read-only to subscribers; reconnects resume known surfaces; snapshot and restore; waking does not overwrite a newer write; a member's view reaches only that member's connections, and an action from a client id with mixed tokens is refused; a connection's own view (a connection view, statewalker/statewalker-root#909) reaches only that connection and goes when the last connection under its client id ends.
- `tests/connection.test.ts`: a runtime's prefix, its connection paths and the page's paths.
- `tests/entries.test.ts`: the test client is only in `./testing`, and the main entry does not re-export the kernel's tool names.
- `tests/layering.test.ts`: the layering the package boundaries kept before statewalker/statewalker-root#948: `./access` imports only `@statewalker/webrun-biscuit`; `./edge` imports `./access` and the main entry only; nothing else imports `./edge`, and the rest reaches `./access` through its entry. It fails on a file that breaks one of them.
- `tests/access/access.test.ts`: tokens expire and are tied to their key, the bearer's two places, `authorize` by owner and access list, attenuation, a later block that cannot grant, revocation of a token and those narrowed from it, `authorizeProfileWrite`.
- `tests/access/agents.test.ts`: an agent's token names its agent and keeps its user; rules for agents and fragments' default rules only narrow, and an agent never exceeds its user; an agent runs only commands exposed to agents.
- `tests/access/paths.test.ts`: roles and teams (a team as owner or in the access list, a team claimed late counts for nothing), path rules (the most specific wins and never widens, a view URI is its resource's), redaction.
- `tests/access/covers.test.ts`: `covers`.
- `tests/edge/mcp.test.ts`: the MCP server against the 2026-07-28 specification's schema (`tests/edge/mcp-2026-07-28.schema.json`): `server/discover`, `tools/list`, `tools/call` with its results, failures and input requests, and the errors (unsupported version, missing `_meta`, header mismatch, unknown method, the 2025 handshake).
- `tests/edge/edge.test.ts`: unknown routes, the token requirement, public and non-public methods, the dev and debug switches, no WebSocket across peers, MCP `tools/list` and `server/discover` (the server named after the application), every route under the prefix and the old aliases, `commands/<id>`, `http/<fragment>/<path>`, `fragments/<id>/<path>`, the OpenAPI route and `host.json`.
- `tests/edge/peer-attestation.test.ts`: an attested peer reaches the runtime; a forged, moved, re-queried, re-peered or expired attestation is a 401; a token's signature is no attestation and an attestation no token; the header never reaches the runtime.
- `tests/edge/entry.test.ts`: the entry exports `edge` alone.

More end to end in `apps/files/tests/edge.test.ts`, `http.test.ts`, `forward.test.ts`, `discovery.test.ts` and `mcp.test.ts`.

The cells run end to end in every application's tests (apps/files' and apps/notes' most).

## Layer

<!-- layer:begin (pnpm run docs) -->
**Runtime**, layer 2 of 8: the app runtime's cells (Durable Objects), their RPC, the view hub, tokens (./access) and the one HTTP entry (./edge).

- Builds on: [`core.kernel`](../core.kernel).
- Used by: [`core.host.browser`](../core.host.browser), [`core.host.node`](../core.host.node), [`core.host.workerd`](../core.host.workerd), [`core.page.browser`](../core.page.browser), [`devkit.app-shell.node`](../devkit.app-shell.node), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.typescript`](../../fragments/org.statewalker.typescript), [`system.agents`](../../fragments/system.agents), [`system.files`](../../fragments/system.files), [`system.peers`](../../fragments/system.peers), [`system.s3`](../../fragments/system.s3), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
