# @statewalker/core.sdk

What fragments are written against, and every runtime, host and page builds on: how a fragment is declared and checked, typed tokens and keys, the registry of contributions, the workspace of mounts, projects and resources, the application catalog, the app runtime's API, who may do what (`./access`) and the storages a host can open (`./files`). It uses no host API and no React, so it runs in any JavaScript runtime.

## Provides

- `.`: the fragment format (`defineFragment`, `defineSidecar`, `defineServer`, `command`, `provide`, `menu`, `setting`, `settingsGroup`, `messages`, `viewType`) and its checks (`checkKeys`, `checkRequires`, `providedIds`).
- `.`: a server half's `fetch` (`ServerFetch`, `ForwardedRequest`, `ForwardedResponse`), which requests to `/runtimes/<user>/<name>/fragments/<id>/<path>` reach, and its context (`ServerContext`):
  - `kv`, and `storage` (`SqlStorage`): the SQLite database of the calling fragment's own instance (its Durable Object's, on every host), never another instance's. A fragment may keep tables of its own there beside the instance's `kv` table, which it must not touch: name them apart, as indexer-sqlite's `idx_*` and `__indexer_manifest`. They survive the instance's sleep; its purge drops them.
  - `files(spec)`, `access`, and `alarm`: the instance's one alarm, which calls its server method `alarm` (`ALARM`) when it comes.
  - Keyed instances (statewalker/statewalker-root#954, `instances.ts`; ADR keyed-fragment-instances): besides its main instance, `<app runtime>/<fragment id>`, a fragment reaches further instances of itself, one per key it chooses (a run, a document), named `<app runtime>/<fragment id>:<key>` (`instanceName`, `instanceOf`; a key is 1 to 128 characters without `/`, `isInstanceKey`). Each has the fragment's server methods, its own `kv`, `storage` and alarm, and sees its key as `ctx.key` (undefined in the main one). The runtime half reaches one with `f.instance(key).server` (or `.for(caller).server`); server methods with `ctx.instances`: `main`, `get(key)`, `keys()` (the keys the main instance registered) and `delete(key)` (purges it), each call carrying the call's envelope (`ctx.instances as ServerInstances<S>` for typed calls). Nothing else reaches them: not the edge, not another fragment. A keyed instance registers in the main one on its first call; the main one's purge, the runtime's removal, and its export and import walk the keys. `workflowOf(ctx, Flow)` and `ctx.jobs` are the main instance's only.
  - `emit(event)`: an event to its app runtime, which the fragment's runtime half hears through `f.on(listener)`.
  - `watch(spec, onChange)`: the host's watcher of a storage; undefined where the host has none.
  - The host bindings the fragment declares in `bindings`, each under its own name: `bindings: { loader: true }` gives `ctx.loader`, the host's Worker Loader (`WorkerLoader`, `WorkerCode`), undefined where the host has none. `bindingsOf(fragment, host, appRuntime)` is what a host's cell adds to the context, so a binding reaches only the fragments that declare it.
  - Workflows (statewalker/statewalker-root#879): `bindings: { workflows: [{ name, class }] }`, each class a `WorkflowEntrypoint` (the platform's base class with Cloudflare's shape: `run(event, step)`, `step.do`, `step.sleep`, `step.waitForEvent`; `this.env` a `WorkflowEnv`, its app runtime and its fragment's own server methods), is reached by value: `workflowOf(ctx, Flow)` gives Cloudflare's Workflow API (`create`, `createBatch`, `get`, and each instance's `status`, `pause`, `resume`, `terminate`, `restart`, `sendEvent`), typed by the Workflow's params and its result (`WorkflowParams`, `WorkflowOutput`: `status().output`). The value is found by identity among the declared ones (`workflowNameIn`); one not declared throws, and no Workflow is reached by its name. The name stays its identity on the host: a host runs one Workflow per (fragment, name) (`workflowsOf(catalog)`, `workflowNameOf`, `workflowBindingOf`), and jobs and instances store it, so renaming one orphans those running. `workflowOf` scopes its instance ids to the calling app runtime (`scopedWorkflow`, `workflowScopeOf`), so no fragment reaches another fragment's instances or another runtime's, and seals the params with whose instance it is, which the host's entrypoint opens (`openWorkflowEvent`).
  - Durable Object classes (statewalker/statewalker-root#940, `objects.ts`): `bindings: { objects: [{ name, module, export }] }` declares a class by the module that exports it and its export's name, so a host that runs no Worker of the application (plain Node) never imports it (it may import `cloudflare:workers`). A host that runs the application's Worker exports each class under `objectClassOf` and binds it under `objectBindingOf` (`objectsOf(catalog)`; devkit's build and CellB's project configuration), and the fragment's server methods get its namespace as `ctx.objects.<name>` (`ObjectNamespace`, `objectBindings(catalog, env)`); elsewhere `ctx.objects` is undefined and the fragment says what it cannot do there. A Durable Object may not do I/O on behalf of another one (workerd, Cloudflare), so an object asks the runtime instead (statewalker/statewalker-root#942): the fragment's runtime half answers with its declared `answer: (op, args) => …` (`defineFragment`), and its server half reaches that answer with `ctx.ask(op, args)`, its objects with the app runtime's internal `objectCall(fragmentId, op, args)`.
  - Jobs (statewalker/statewalker-root#880, `jobs.ts`): `ctx.jobs.start(Flow, { title, params })` starts a declared Workflow, named by its value and its params typed by it, as a job of the call's principal (and agent), recorded in the app runtime's index; its run acts as that starter (the call's user and agent are sealed with its params, `WorkflowCaller`, and its `env.server` calls carry them: the instance checks their access as the runtime knows them when the run calls, their teams the latest their tokens named); its run gets `this.env.job` (`progress`, `log`, the cancel's `signal`, `waitOn(kind, wait)`: the job waits on a person while `wait` runs, `JobInfo.waitsOn` (`request`, `ask-user`, `approval`; statewalker/statewalker-root#922), which a `JobSource` sets on its own jobs too; `JobCancelled` where a cancelled run's next step would start), and `this.env.runtime(name, ...args)`: the fragment's runtime step `name` (`Fragment.steps`, statewalker/statewalker-root#882), run in its app runtime on the workspace assembled now, told the job it serves (`StepScope.job`), for long work that needs the runtime half (the build fragment's builds); the runtime refuses a step of a job it does not hold, of another fragment, or that has ended. A step acts as the job's starter, as `env.server` does: `scope.caller` is a handle of theirs for that step alone, so `Access`, `Projects`, a project's guarded files and its adapters (`ctx.get`) act with their access (their agent's rules for an agent's job, their teams the latest the runtime knows); a starter no longer a member is refused before the step runs; a command run for that handle is refused (it is no token). A job of the runtime's own has no caller. The runtime provides `Jobs` (`runtime/jobs`): `list`, `get` (the log after a stamp, the result), `cancel` and `onChange`, each as the caller (`JobInfo`, `JobDetail`, `JobEvent`). A fragment whose jobs are its own, not its Workflows (an FSM process run, statewalker/statewalker-root#885), lists them in the same views through `Jobs.provide(source)` from its runtime half's `start`: a `JobSource` (`list`, `get`, `cancel`, `onChange`, each as the caller) whose jobs the index names `<fragment>:<id>` (`sourceJobId`) and lets the caller see and cancel by its own rules on the starter and agent the source answers. A fragment provides only its own jobs (`source.fragment` its own id) and only from its `start`: the runtime refuses any other provide, so no fragment answers for another's jobs; a source's answer for an id other than the one asked is taken as none.
  - `Fragment.start(scope, f)`: the runtime half's own start. The app runtime calls it once it has assembled its workspace: on the first call of each wake (a call, an alarm, an instance's event, a job's report), and again each time the workspace is replaced (a fragment installed, removed or upgraded), the old workspace's stops running first. It runs in the runtime cell, the same on every host, as the runtime's own work (`scope.caller` is undefined), once per assembled workspace. It may subscribe to what the runtime or other fragments provide (an adapter's `onChange`, `f.on`) and return the function that stops it; it must not start long work or wait on a caller, and a start that throws is logged and skipped. A command or a provided adapter runs only when someone calls it; `start` is for what must be heard before anyone does: system.jobs hears every job's end to notify its starter.
  - A job step that needs the runtime's workspace (a project's files through `ProjectFiles`, the mounts, another fragment's commands) reaches it through the runtime half, by default directly: `this.env.runtime(name, ...args)` runs the fragment's `steps[name]` there and answers its result (above), as the build fragment's builds do, one step per task (`fragments/org.statewalker.build`, `workflow.ts`, `builds.ts`); a step a restart cut is an attempt that did not finish, so give such a step retries and keep it safe to run again (on CellB it resumes only once its engine is reached: statewalker-platform#456). New code uses this path. The existing alternative, for a job of the runtime's own only and not for new code, is events, as the wiki's background re-index does (to move onto `env.runtime`: statewalker-platform#457) (`fragments/org.statewalker.wiki`, `workflow.ts`, `background.ts`, `server.ts`): the run's `env.server` reaches the fragment's instance only, and the instance's `emit` reaches the runtime half:

    ```ts
    // workflow.ts: one step asks, then waits for the answer as an event
    await step.do(`ask ${n}`, async () => (await this.env.server("request", event.instanceId, n, input), null));
    const { payload } = await step.waitForEvent(`wait ${n}`, { type: `done-${n}`, timeout: "10 minutes" });
    // server.ts: the instance passes the request on, and the answer back to the job
    request: ({ emit }, job, n, input) => emit({ type: "request", job, n, input }),
    answer: async (ctx, job, n, result) =>
      (await workflowOf(ctx, Flow).get(job)).sendEvent({ type: `done-${n}`, payload: result }),
    // start(scope, f): the runtime half does the work in the runtime cell and answers, through
    // its own adapter `Work` (a forward of `answer`), as the runtime
    f.on((e) => { if (isRequest(e)) void work(scope, e.input).then((r) => scope.get(Work).answer(e.job, e.n, r)); });
    ```

    The engine keeps an event sent before the step waits for it (on every host). The work runs as the runtime, so a member never gets its result directly: filter by the caller where it is read (`access.check`), or answer only what the job's starter may see. An answer that never comes (the runtime restarted during the work) ends the wait at its timeout.
- `.`: typed tokens (`commandToken`, `adapterToken`, `viewToken`, `changeToken`; a command token's `http: { method, path }` is the route it answers at, `HttpRoute`) and keys (`splitKey`, `ownsKey`, `toolName`, `commandOfTool`, `isHttpPath`, `matchHttpPath`).
- `.`: the fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1004), its only one: the old forms (`commandToken<A, R>`, a title as `command`'s third argument, `contributes` as a function and its `FragmentLink` server part, `version` and hand-written `bindings.workflows` in `defineFragment`, `reloadOn`) are removed (statewalker/statewalker-root#1014):
  - `commandToken(id, { title, access, expose, http, input, output, errors })`: each schema plain JSON Schema or a Standard JSON Schema object (Valibot's `toStandardJsonSchema`, zod 4, TypeBox, ArkType), converted once to plain JSON Schema 2020-12 (`jsonSchemaOf`; a refinement or a transform JSON Schema cannot say throws), the token plain data; the handler's argument and result types and the errors' data inferred from them (`ArgsOf`, `ResultOf`, `ErrorsOf`).
  - `command(Token, run, { title?, menu? })`: the handler, its title (the token's by default) and its menu items (one or a list, each titled as the command unless it says otherwise). Its input is checked before `run`: a refused input fails with `invalid-input` and `data.problems`, each told by its property's `description`; an undeclared throw is `internal`, whatever the token declares.
  - `adapter(Token, (f) => impl)`: the fragment's own gateway to its server part, created for each caller (`Adaptable.getFor`); its link (`AdapterLink`) has `server` and `instance(key).server` acting as that caller, `asRuntime()`, `setting(key)` and `publish(change, payload)`. Commands and views reach adapters with `ctx.get(Token)` (`Ctx`, with `t(key, english, params)` from the runtime's `Texts`), which acts as the call's caller, also on another fragment's adapter. A view's `load` and a fragment's `start` act as the runtime; code outside a call's context names who acts (`handle.getFor(Token, caller)`, `requireFor`): `workspace.get` and `workspace.require` refuse a gateway. A view's actions have their connection's caller.
  - `viewType({ …, title, icon, on })`: its tab's title (translated as `views.<local name>`, in its data as `title`) and icon, and the typed changes that reload its open objects (the runtime's hub reloads them); a server part announces one with `ctx.emit(changed(Token, payload))`, an adapter with `f.publish`.
  - `fail(Token, code, data)`, typed by the token's `errors`: a `CommandFailure` (`code`, `message` from the error's `description`, `data`).
  - `defineServer(methods, { workflows })` and the short `workflow(({ payload, step, server, job }: WorkflowRun<P, S>) => …)`, a `WorkflowHandle<P, O>` with its result `O` inferred: the fragment's `bindings.workflows` are derived from them, and code names each by its value (`ctx.jobs.start(flow, …)`, `workflowOf(ctx, flow)`; ADR fragment-declaration-api, amendment of 2026-12-21, statewalker/statewalker-root#1026).
  - `validate(schema, value)`: the schema's own `~standard.validate` (Standard Schema V1: an SDK schema's, which is `@cfworker/json-schema`, a Valibot or zod schema's; plain JSON Schema as `s.json`), its issues answered as problems `{ at, message }`; it throws for a schema that answers a Promise, which `validateAsync` awaits. A command token keeps each schema's `~standard` beside its JSON, so the runtime checks with the schema it declares; stored state checks each `put` the same way, and refuses an async schema when the server part is defined. No host installs a validator (statewalker/statewalker-root#1031); `contractProblems(api)` names every command token of an `api.ts` without a title, an output or descriptions, for contract tests.
- `.`: the `Registry` of contributions; `Registry.fragments()` lists the fragments contributed, those that contribute nothing too.
- `.`: the `Workspace` with its `Mount` (where a storage attaches: `MountDeclaration`, `mount://<name>`), its `Project` (a folder with `.project/manifest.json`, or a declared one: `project://<name>`, kept by `setProjects` from what the files fragment finds; `ProjectManifest`, `DeclaredProject`, `ProjectData`, the `Projects` adapter), `Resource` (its `mount`, its `project`) and `ResourceView`; URIs (`parseUri`, `parentUri`, `childUri`, `mimeOfName`), `toBase64` / `fromBase64`.
- `.`: the catalog (`newCatalog`, `applicationOf`, `compareVersions`), an application's brand (`Application.branding`, a `Branding`: `title`, `accent`, and optionally `logo`, `favicon`, `tokens: { light, dark }`, `fonts` and `runtimeBadge`, which its page applies; statewalker/statewalker-root#915, #917), an application's rewording of the chrome's texts (`Application.messages`, as bundles ranked above every sidecar: `applicationBundles`; the protected texts it may not reword, the vault's, consent, access, grants and permissions: `isProtectedKey`; statewalker/statewalker-root#916) and an application's hosting needs (`Application.hosting`: `crossOriginIsolated`). `hostingOf(catalog)` is the union a host serves; `hostingHeaders(hosting, "page" | "frame")` gives the headers: COOP and COEP on the page, COEP and CORP on a frame it embeds.
- `.`: the app runtime's API tokens: `Settings`, `Vault`, `Content`, `Views` (its `members()`: the members the view hub serves now, each with `sees(uri)` under every token their connections hold, which stay in the runtime; for what a fragment sends one member alone), `PageFiles`, `Peers` (which a fragment provides: the peers that may reach the runtime) and `Access`. `Access.run` runs a command in process for a caller (through `withCaller`) past the same checks as the runtime's entry; `Access.covers(from, to)` says whether whoever may read under `to` may read `from` too. `AgentGate` (`runtime/agent-gate`, provided by a fragment: the assistant's policy) is what every MCP tool call passes before it runs; it may refuse, or ask first. `RuntimeApi.proposeInstall(ids, { reason })` asks the owner to install fragments the runtime lacks (`InstallProposal`); it installs nothing.
- `.`: a call's questions (ADR agent-and-ui-protocols 9, statewalker/statewalker-root#921): `CommandScope.ask` (an `AskCaller`) asks the caller's person in band when the caller answers that way (an MCP client's input requests); a command that asks (`ask-user`, an approval under Ask) asks there when present, else on the page. A registry command's `run(args, caller, ask)` and `withCaller(scope, caller, ask)` carry it to the commands it runs. A `Question` is a title, a message and the `fields` it asks for (none: accept or decline); a `QuestionAnswer` is accepted with a value per field, or declined. The runtime may answer by running the call again from the start, so a command asks before it acts.
- `.`: `RuntimeApi.member(user)` gives a member's principal as the runtime knows them now, without a call of theirs (a view of theirs loading): their level from the owner and the access list, with a team's grant counted for the teams their latest token named. `Access.ofMember(user)` gives their path rules.
- `.`: `Members` (`runtime/members`): the access list for fragments (system.members): `list` (the owner, then the users and teams by name with their level), `set` and `remove`, refused without an admin's own token (never an agent's), and `onChange`, which also hears members' pages connect and leave.
- `.`: a client's attach to an app runtime: `attachWorkspace(snapshot, link, halves)`, `snapshotOf` (the runtime's side), `proxyCommand`, `isRuntimeEvent`.
- `./views`: the view object types `View`, `ViewType`, `ActionContext`, `ViewRef`. It is its own entry because its `View` (a view object) is not the main entry's `View` (an adapter that opens).
- `./a2ui`: how a fragment describes its views. The A2UI messages its surfaces are built with (`text`, `row`, `column`, `divider`, `list`, `field`, `button`, `image`, `act`, `bind`) over webrun-views' `ui`, their types (`Component`, `Binding`, `Bound`, `A2uiMessage`, `ActionMessage`), and the shared views: `Editor` (the view every editing fragment provides), `editorRef`, `editorHead`, `watchesOwn`. It renders nothing.
- `./client`: the contract of a fragment's client half: `ClientModule`, `ClientRenderer` (components, surfaces, page items), `ClientContext` and `InstanceContext` (what the page gives it: `run`, resources' bytes, and `narrow`, a `NarrowedLink` under the page's token narrowed by a Biscuit block), `ClientElement`, `SurfaceInfo`, `PageItem`, `PageTranslate`, and `draftText` (a text bound to a view object's draft field).
- `./schema` (prototype, research 08 and 10): core.sdk's schema builders `s.*`, whose results are plain JSON Schema 2020-12 and Standard (JSON) Schema objects typed by `Infer`, and `declare(ID, { toJsonSchema? })` whose commands take them or a record of them (a strict object). A library's schema (zod 4, ArkType, Valibot through its converter) goes wherever an SDK schema goes, or through `s.from(schema, toJsonSchema?)`: plain JSON from then on, typed by the library, which core.sdk never imports.
- The main entry's `declare(ID)` builds every key from the id written once (`key`, `command`, `adapter`, `change`, `view`, `viewObject`); `forward(...names)` is a fragment's gateway forwarding to its server part as the caller, with no `then`; `ServerOf<Api>` checks a server part against it; `defineFragment` takes `contributes` as an array (`declaredContributions`) and no version; `withServer(fragment, server, { version })` pairs a runtime half with its server part built apart.

For one release the old names still read: `ProjectDeclaration` (a `MountDeclaration`), a Workspace's `projects` option (its mounts), `project://<mount>` with no project of that name (the mount), and `RuntimeApi.addProject` / `updateProject` / `removeProject` (the mount methods).

### `./access`, `./access/tokens`, `./access/peer`: who may do what

Biscuit session tokens that the edge mints and their holders can narrow, the authorizer that decides one request against them, and path rules that hide or narrow parts of a mount for some users or for agents. The edge, the cells and fragments use them. Three entries, so that only what signs or verifies carries the cryptography:

- `./access`: the refusal (`AuthError`), levels and roles, path rules and redaction. No dependency; what a fragment usually needs.
- `./access/tokens`: session tokens and the authorizer, over `@statewalker/webrun-biscuit`.
- `./access/peer`: a host's word for a peer it proved, over Web Crypto.

What they hold:

- Tokens (`./access/tokens`): `issueToken`, `attenuate`, `asAgent`, `bearer` (from the `Authorization` header, else `?token=`), `verifyToken`, `revocationId` and `revocationOf` (the id with the time the token expires), `hex`.
- Agents (`./access/tokens`): `asAgent(token, name)` adds `agent(<name>)` in a later block, which `verifyToken` reports as `agent`. Such a token runs only the commands exposed to agents (`expose` naming "agent"): `authorized` refuses any other with a 403, at the runtime's entry and in process alike.
- Decisions (`./access/tokens`): `authorize` (the user; 401 if the token is missing, forged, expired or revoked, 403 if refused), `authorized` (the user with the token's teams and agent) and `authorizeProfileWrite` (only the owner's own token writes their profile). The facts of one request are a `Facts`.
- Roles and teams (`./access`): `levelOf`, `roleOf`, `memberLevel`. The access list names users and teams by role: owner (`admin`), editor (`write`), viewer (`read`).
- Path rules (`./access`): `PathRule` (a URI or a glob, `hidden` / `read` / `write`, for a user or team, a role, everyone, or agents only with `agent: true`) and `pathAccess(rules, subject, defaults?)`. The owner's rules come first, then those for agents, never above the user, then the fragments' defaults, which only narrow; an owner's rule of the same audience that names the defaulted path, or something under it, sets a default aside. `resourceOf` gives the one spelling of a URI the rules compare (a view URI's resource).
- `redact(value, visible)` and `urisIn(value)`: the safety net over what leaves the app runtime. Hidden URIs are dropped from lists and nulled in fields.
- `covers(rules, defaults, from, to)`: whether whoever may read something under `to` may read `from` too, for every subject. It is conservative; the runtime uses it to decide what its own work may copy from a source into an output folder.

A session token says who its user is and when it expires. Its holder can narrow it with more blocks (an agent's token, a peer's grant); a later block adds checks but never rights, because the authorizer trusts only the first block and its own facts. A token's first block may name its user's teams; a team claimed in a later block counts for nothing. Path rules narrow a level under a path, never widen it; the most specific rule naming the principal wins. Every value goes into the Datalog as a parameter, never into its text.

`./access/peer`: a proven peer on a Worker host, whose `fetch(request, env)` takes no `peer` argument. The host's mesh server attests the peer HTTPeers proved with `attestPeer(request, peer, secret)`: the header `x-statewalker-peer` (`PEER_HEADER`) carries the peer, an expiry (`PEER_ATTESTATION_TTL`, 30 s) and an HMAC-SHA256 under the gateway's secret key (`AUTH_SECRET_KEY`, which only the host and its Worker hold) over its own context (`PEER_ATTESTATION_CONTEXT`, so no other signature of that key verifies as one, nor the reverse), the peer, the expiry, the method and the path with its query. `attestedPeer(request, secret)` reads it back. `@statewalker/core.host/edge` takes the peer from a valid attestation (an in-process `peer` argument wins), strips the header from every request, and answers 401 to one that does not hold: a request from outside cannot claim a peer.

### `./files`: the storages a host can open

The registry of files backends, by name, which open a Mount's storage: `registerFilesBackend(name, open)`, `filesBackends()`, `openFiles(spec, ctx)`; and of their watchers: `registerFilesWatcher`, `filesWatchers`, `watchFiles` (what a fragment instance's `ctx.watch` uses). A host registers what it can open (`node`, `opfs`, `local`; core.host's `sqlite`), and so may a fragment that brings a kind of storage (system.s3's `s3`). `BackendContext` gives a backend the instance's own SQL storage (`InstanceStorage`), named without any host's types.

## Requires

- `@statewalker/webrun-files`: the `FilesApi` type behind a mount's storage.
- `@statewalker/webrun-views`: the declarative view types `./views` builds on, and the `ui` builders behind `./a2ui`.
- `@cfworker/json-schema`: the checker behind the SDK schemas' (`s.*`) own `validate` (JSON Schema 2020-12, in every runtime, workerd included), so a bundle carries it only when it makes an SDK schema. No schema library: a fragment that writes its contracts or its stored state in Valibot (or another Standard Schema library) has it as its own dependency, and Valibot checks them.
- `@statewalker/webrun-biscuit`: [Biscuit](https://www.biscuitsec.org/) tokens and Datalog, for `./access/tokens` alone.
- Any JavaScript runtime: no host API (Web Crypto for `./access/peer`).

## Use

```ts
import { adapter, adapterToken, command, commandToken, defineFragment, defineServer, fail, forward, type ServerContext } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

const ID = "org.example.hello";
// api.ts: the contract, plain JSON Schema at run time; the handler's types come from it
export const Greet = commandToken(`${ID}/greet`, {
  title: "Greet",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ name: v.pipe(v.string(), v.maxLength(100), v.description("Who to greet")) })),
  output: json(v.object({ message: v.string(), count: v.number() })),
  errors: { busy: json(v.pipe(v.object({}), v.description("Too many greetings"))) },
});
export const Greeter = adapterToken<{ greet(name: string): Promise<number> }>(`${ID}/greeter`);

// its stored state, declared with core.sdk's schemas
const state = { n: s.integer({ default: 0 }) };
const server = defineServer(
  { greet: ({ state }: ServerContext<typeof state>, _name: string) => state.get("n") },
  { state },
);

export default defineFragment({
  id: ID,
  server,
  contributes: [
    // the only gateway to the server part, acting as each call's caller
    adapter(Greeter, forward("greet")),
    command(
      Greet,
      async (ctx, { name }) => {
        const count = await ctx.get(Greeter).greet(name);
        if (count > 1000) fail(Greet, "busy", {});
        return { message: `Hello, ${name}`, count };
      },
      { menu: { menu: "view", key: "Ctrl+G" } },
    ),
  ],
});
```

A fragment declares its tokens in its `api.ts` and its contributions with `defineFragment`; its `views.ts` returns components built with `./a2ui`, and its client half exports `activate(renderer: ClientRenderer)` (`./client`). A client attaches with `attachWorkspace`: its own `Workspace` from the runtime's `AttachSnapshot`, the same tokens, adapters from the fragments' client halves (local, or over the runtime's commands with `proxyCommand`), and `apply(event)` for each `RuntimeEvent` the runtime pushes.

Tokens and decisions, with `./access` and `./access/tokens`:

```ts
import { asAgent, authorize, bearer, issueToken } from "@statewalker/core.sdk/access/tokens";
import { pathAccess } from "@statewalker/core.sdk/access";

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

A storage of another kind, with `./files` (this is how `@statewalker/core.host.node` adds its own):

```ts
import { registerFilesBackend } from "@statewalker/core.sdk/files";
import { NodeFilesApi } from "@statewalker/webrun-files-node";

// a Mount declared as { backend: "node", root: "/abs/dir" } opens this
registerFilesBackend("node", ({ root }) => {
  if (!root) throw new Error('The "node" backend needs a root directory');
  return new NodeFilesApi({ rootDir: root });
});
```

## Test

Node only, `pnpm test`:

- `tests/model.test.ts`: adapter lookup (priority, MIME type or name ending, walking up resource, project, workspace), memo, URI forms.
- `tests/projects.test.ts`: `mount://` and `project://`, projects kept with unique names, a resource's project, and the old names that still read.
- `tests/resource-views.test.ts`: view providers, chains, caching.
- `tests/call-questions.test.ts`: a caller's `ask` reaches the command's scope and every command it runs (statewalker/statewalker-root#921).
- `tests/registry-fragments.test.ts`: `Registry.fragments()`, until a source is removed.
- `tests/http-commands.test.ts`: a command's declared HTTP route, its checks, and routes that clash.
- `tests/client.test.ts`: snapshots and attach.
- `tests/keys.test.ts`, `tests/mime.test.ts`: keys and MIME types by name.
- `tests/hosting.test.ts`: hosting needs and their headers.
- `tests/a2ui-entries.test.ts`: what `./a2ui` and `./client` offer.
- `tests/boundaries.test.ts`: it imports only its declared dependencies; `src/access` and `src/files` reach the rest only where allowed; only `./access/tokens` imports the token library; no two modules import each other at run time.
- `tests/access/access.test.ts`: tokens expire and are tied to their key, the bearer's two places, `authorize` by owner and access list, attenuation, a later block that cannot grant, revocation of a token and those narrowed from it, `authorizeProfileWrite`.
- `tests/access/agents.test.ts`: an agent's token names its agent and keeps its user; rules for agents and fragments' default rules only narrow, and an agent never exceeds its user; an agent runs only commands exposed to agents.
- `tests/access/paths.test.ts`: roles and teams (a team as owner or in the access list, a team claimed late counts for nothing), path rules (the most specific wins and never widens, a view URI is its resource's), redaction.
- `tests/access/covers.test.ts`: `covers`.
- `tests/standard-schema.test.ts`: every check through the schema's own `~standard.validate`: issues as problems, plain JSON as `s.json`, an async schema, tokens keeping Valibot's and zod's checks beside unchanged JSON, stored state in Valibot, an async state schema refused, a `put` answering a Promise.
- `tests/declaration-api.test.ts`: the declaration API: schemas from Valibot and plain JSON Schema, a refinement refused, `validate`'s problems, `fail`, a command's title, menu items and refused input, `changeToken`, `contractProblems`.
- `tests/declaration-types.test.ts`, checked by `pnpm typecheck`: the handler's types inferred from its token, `fail`'s codes and data, an adapter's typed link.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Model**, layer 1 of 7: the fragment format, the registry, the workspace, access and the files registry; no host, no UI.

- Builds on: nothing.
- Used by: [`core.host`](../core.host), [`core.host.browser`](../core.host.browser), [`core.host.node`](../core.host.node), [`core.host.workerd`](../core.host.workerd), [`core.shell.browser`](../core.shell.browser), [`devkit.app.node`](../devkit.app.node), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.build-astro`](../../fragments/org.statewalker.build-astro), [`org.statewalker.build-bundle`](../../fragments/org.statewalker.build-bundle), [`org.statewalker.build-modules`](../../fragments/org.statewalker.build-modules), [`org.statewalker.build-notebooks`](../../fragments/org.statewalker.build-notebooks), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.hello`](../../fragments/org.statewalker.hello), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.javascript`](../../fragments/org.statewalker.javascript), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.matrix`](../../fragments/org.statewalker.matrix), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.notes-export`](../../fragments/org.statewalker.notes-export), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.planner`](../../fragments/org.statewalker.planner), [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.tally`](../../fragments/org.statewalker.tally), [`org.statewalker.todos`](../../fragments/org.statewalker.todos), [`org.statewalker.typescript`](../../fragments/org.statewalker.typescript), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`system.agents`](../../fragments/system.agents), [`system.explorer`](../../fragments/system.explorer), [`system.files`](../../fragments/system.files), [`system.jobs`](../../fragments/system.jobs), [`system.l10n`](../../fragments/system.l10n), [`system.members`](../../fragments/system.members), [`system.peers`](../../fragments/system.peers), [`system.s3`](../../fragments/system.s3), [`system.workbench`](../../fragments/system.workbench), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
