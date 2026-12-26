# @statewalker/core.host

## 0.1.0

### Minor Changes

- e22d5d6: Access lists and path rules hold people's keys, not their names.
  
  - A session token carries the public key its user signed in with, as `key:<public key>` beside their teams (`principalOf`, `@statewalker/core.sdk/access/sign-in`).
  - `share`, `Members.set` and `setRules` look a name up and keep its key. `Members.list` still gives names. A name nobody has is refused with a 404; the Team view says to send an invite link first.
  - **Breaking:** for someone who signed in with a key, an access list entry with their user name gives nothing, and a path rule with it only narrows. On a deployment that moves from the development login to invite links, share each runtime again after people have joined.
  - When a name gets a new key, its own runtimes stay with it. What others shared with it has to be shared again.
  - `setRules` returns a promise inside a runtime.
- 6f04cf7: The core packages' names and boundaries before the first publish (statewalker/statewalker-root#952, ADR package-names-and-boundaries; after #948). `core.sdk` is what fragments are written against: it was `core.kernel`, and now also holds access (`./access`, `./access/tokens`, `./access/peer`) and the registry of files backends (`./files`). `core.host` is what every host shares: it was `core.app-runtime`, with the one HTTP entry as `./edge`. `core.shell.browser` is the page: `core.page.browser` (now `./connection` and `./vault`) and `core.workbench.view-shadcn` in one package. None of the old names was published.
- 1c1019d: The archive store and repository versions (statewalker-root#980). `ArchiveStoreCell` (one `STORE` object per host) keeps fragment archives by id and content hash, checks each half's hash on upload, and refuses to remove an archive an app runtime has installed, naming the runtimes. The runtime configuration gains a host-written `resolved` section, an optional field of format 2 (the previous release ignores it), whose set is the runtime's repository version (`describe().repository`). The store has a scope per owner until the publish policy is decided. `install` resolves a fragment from the store, `upgradeFragment` moves it to another archive, and `remove` releases it. The runtime answers `archives`, `uploadArchive` and `removeArchive`. `runtimeWorker` gives `ArchiveStoreDO` (`ARCHIVE_STORE_OBJECT`), the in-process host binds it, and the devkit's workerd host binds what an application's `wrangler.jsonc` binds. `install` is now async.
- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- 75919ce: The fragment supervisor on workerd (statewalker-root#981). `runtimeWorker(catalog, { shared })`, given the host release's shared modules, makes `FragmentDO` a supervisor: an instance whose app runtime installed its fragment from the archive store loads one dynamic worker, code id `<fragment id>@<server hash>`, and runs the server half in a facet that holds the fragment's storage, restarted on the new code at an upgrade with its storage kept, deleted by a purge. The supervisor keeps the envelope and access checks, the alarm, the key registry and the purge (`FragmentCell`'s new `loaded` port; `ServerFacetCell` and the `./facet` entries of core.host and core.host.workerd run the facet's side). The facet's env holds only the `LOADER` forwarding stub (`LoaderForward`) for a fragment whose archive declares `bindings.loader`, which `buildFragmentArchive` now writes. The runtime answers `resolvedOf` to its instances. The devkit's workerd host passes the variables of an application's `wrangler.jsonc`.
- a21c2b1: The hub's view tabs and typed changes (statewalker-root#1007, ADR fragment-declaration-api, points 5 and 12). `ViewType` carries `title`, `icon` and `on`; the hub sends each surface its type's title (as its `load` translated it) and icon in its data model at `/surface` (`SurfaceTab`), and the page names a tab no client half describes from it, so an A2UI-only fragment needs no client half. Typed changes go out on the workspace (`Workspace.publish`, `onPublish`), from an adapter's `publish` or a server part's `ctx.emit(changed(Token, payload))`; the runtime holds one subscription per workspace and the hub reloads each open object whose type declares the change once per turn, however many came (`RuntimeViews.changed`). `reloadOn` is deprecated.
- 2d3f975: A job may name the files and folders it works on: `ctx.jobs.start(Flow, { title, params, resources })`. The explorer shows its progress on them, through the jobs fragment. Whoever may read a file sees that something works on it; the job's title and the button that opens it are for those who see the job.
- b5dad27: Keyed fragment instances (statewalker-root#954): a fragment reaches further instances of itself, `<app runtime>/<fragment id>:<key>`, from its runtime half (`f.instance(key).server`) and its server methods (`ctx.instances`: `main`, `get`, `keys`, `delete`; `ctx.key`). Each keeps its own storage and alarm; the main instance registers every key, and its purge, the runtime's removal, export and import walk them. `ServerContext.instances` is new and required, so a hand-made context in a test needs it.
- 297444f: A person can use several devices, each with its own key. Settings > You lists them, removes one, and links another with a QR code and six digits compared on both.
- 70cf1f6: `Members` (`runtime/members`): the app runtime's access list for fragments, read by its members, changed by an admin's own token as the runtime's `share` is, and heard when it changes or a member's page connects or leaves. Taking access back (`share` with null, `revoke`) now also ends the view connections it had let in, as it did the events connections. The kit has the icon `users`.
  
  A changed role reaches the pages that member already has open: their connection ends and the page connects again under the new level. A page whose token has only expired is no longer closed when someone else is removed.
- 020efa4: A member can leave a workspace from View > Team, and Settings > You says who this browser signs in as and signs it out.
  
  - `Members.leave` (`@statewalker/core.sdk`): a member gives up their own access. Refused to the owner, to an agent, and to somebody who is here through a team.
  - Signing out deletes this browser's key, the only one that opens the name: it asks first.
  - A page whose person has no access any more says so, and offers their own workspace. Before, it said that the server was not answering, and kept trying.
  - The local server (`pnpm serve`) closes a page's connections when the runtime ends them, as the deployed host does.
- 54c136f: A platform in the browser tab needs no login, and a deployment has no development sign-in.
  
  - The tab's worker signs its own page in (`POST /auth/local`, answered by `serveBrowserHost` and never by the application's Worker). It no longer sets `AUTH_DEV`.
  - `buildWorkerd()` and `buildCloudflare()` leave `POST /auth/dev-login` out of the Worker, so `AUTH_DEV` opens nothing there. `{ devLogin: true }` keeps it: `runOnHost` and `serve` build with it. A deployment that relied on `AUTH_DEV` gets invite links instead (`statewalker-invite`).
- 2046585: A fragment's Durable Objects ask its app runtime (statewalker-root#942): the runtime half answers with `f.answer((op, args) => …)`, the server half asks with `ctx.ask(op, args)`, and the objects reach the runtime's internal `objectCall` (also over `RUNTIME_SERVICE` on Cloudflare). `FragmentLink.answer` and `ServerContext.ask` are new and required, so a hand-made link or context in a test needs them. Cloudflare's `cloudflareConfig` declares a fragment's object classes in its own Worker (bindings, a migration per class, `nodejs_compat`), and `fragmentWorker` binds them as `ctx.objects`; the devkit's workerd and Cloudflare builds put an imported `.wasm` beside the Worker as a module, workerd's configuration binds the catalog's objects, and the browser's wrangler configuration declares them.
- 3a70700: Each page has its own tabs of files, and each tab its history. A link opens in the tab it is in (`context.open` of a client half's component, `openFile` of the shell), Ctrl+click in a new one; Back and Forward go through what a tab showed; an editor closes with the last tab that shows it. A file opens on the page that asked: a call carries its page (`CommandScope.page`), and `system.files/open` takes `focus: false`. A moved file stays in its tab and its editor.
- 6342ebe: The deprecated declaration API is gone (statewalker-root#1014, ADR fragment-declaration-api): every fragment and application already uses the recommended forms.
  - `commandToken<A, R>(id, meta)` without schemas and without a title no longer compiles: a token's types come from its `input`/`output` schemas, and it has a `title`.
  - `command(token, run, "Title")` is gone: the title is the token's, or `{ title }`.
  - `contributes` is an array only; the function form and the link's `server`, `for`, `instance`, `setting` and `answer` are gone. A start hook gets `(scope: Ctx, f)` with `f.id` and `f.on`, and reaches its server part through its adapter, `scope.get(Token)`.
  - A fragment's `version` comes from its package (`withServer(…, { version })`); hand-written `bindings.workflows` and `reloadOn` are gone: Workflows are the server part's (`defineServer(…, { workflows })`).
  - An undeclared throw in a command always answers `internal` ("Something went wrong"); the `declaresContract` exception is gone.
  - `workspace.require` of a fragment's gateway throws: reach it as a caller with `ctx.get(Token)` (or `requireFor(token, caller)` in the runtime).
- 56dd0c8: Workflows of fragments loaded at run time (statewalker-root#983). A host declares one Workflow, `FRAGMENT_WORKFLOW`, and exports its class, `FragmentWorkflow`, which `runtimeWorker(catalog, { shared })` gives; every fragment installed from the archive store then has `ctx.workflows` and `ctx.jobs`, with no configuration of its own. An instance finishes on the archive it started with; an upgrade reaches the instances created after it. New in core.sdk: `loadedWorkflowScopeOf`, `serverWorkflowsOf`, `WorkflowCode`, and the `code` option of `scopedWorkflow`. A host's `LoadedServer` now names its archive (`code`), and `FacetHost` answers `workflowCall` and `jobStart`.
- 6af4e94: The app runtime checks every command it runs, on every path (the JSON API, MCP, an http-exposed command, a view's action, a nested command; statewalker-root#1005, ADR fragment-declaration-api). The input is checked first: a refused input is `invalid-input`, `data.problems: [{ at, message }]`, each problem told by its property's `description`, under the runtime's `error.invalid-input` text. A declared error (`fail`) is answered `{ code, message, data }`, its message the fragment's `error.<code>` text, by default the schema's `description`. Anything else is `internal` (`error.internal`), the details logged and never sent. The result is checked against `output`, and a mismatch is `internal`. A nested command's failure keeps its code only if the outer command declares it with a schema its data fits. `entry` answers a failure with 400, 422 or 500, its message and `failure`. The runtime's texts are in namespace `runtime`, English by default. core.sdk's `command()` no longer checks the input itself, so no server part bundles the validator. Commands of the old API (no `output`, no `errors`) keep their own thrown errors until they migrate.
- 9fdb4af: The app runtime's supervisor (statewalker-root#982): `runtimeSupervisor(release)` in core.host.workerd's `./worker` loads one dynamic worker per repository version (`runtime@<repository version>`) and runs the app runtime in a facet, so a fragment found only in the archive store installs into a running runtime, upgrades and leaves without a host restart. `RuntimeCell` takes a `RepositoryPort` (its fifth argument; `WorkerOptions.repository`), applies a change that needs new code with `settle`, takes a list of ids in `install`, and fails a removed fragment's command as `contribution-removed`. The devkit builds the host release's runtime modules (`buildRuntimeRelease`, `RELEASE_SPECIFIERS`, `appBuilder`'s `runtimeRelease`).
- 5df17aa: `ServerContext` no longer carries the raw `kv` (statewalker-root#1027): a server part keeps its values in its declared `state` (`defineServer(methods, { state })`), and its tables in `ctx.storage`. Every fragment moved; their keys and stored values are unchanged.
- f53d52a: An application can ship files for a fragment's server part, such as a model's tables: they are in its folder `shipped/<fragment id>/`, the builds take them to every host, and a fragment that declares `bindings: { shipped: true }` reads its own with `ctx.shipped.read(file, range?)`.
- 0322780: People sign in to a host with a key of their own, without a password.
  
  - The host's keeper makes a one-time invite link for a name (`statewalker-invite`, in devkit.app.node). The person's browser makes a key pair, takes the name with it, and signs in by itself from then on. A link made with `--recover` replaces a lost key.
  - A deployment names its address in `AUTH_HOST` (`app.example.org`). Without it, people sign in only on the host's own machine.
  - The edge answers `POST /auth/challenge`, `/auth/enroll` and `/auth/sign-in`. `/.well-known/host.json` names the sign-in as `auth.signIn`.
  - `@statewalker/core.sdk/access/sign-in` has the person's side (`proofOf`, `inviteLink`, `inviteIn`), and `access/tokens` the host's (`issueInvite`, `readInvite`, `issueChallenge`, `readChallenge`).
  - The page shows a sign-in screen on a host without the development login. Its runtime is the signed-in person's, unless the address names another.
  - A runtime is created only under the name of the person who creates it, or of one of their teams. Before, any signed-in user could take an address under somebody else's name.
- ded7ce3: Standard Schema is the validation API (statewalker-root#1031, ADR fragment-declaration-api, amendment of 2026-12-21): every check calls the schema's own `~standard.validate`. `validate(schema, value)` asks the schema (plain JSON Schema with no `~standard` as `s.json`) and throws for an async one, which `validateAsync` awaits. A command token keeps each schema's `~standard` beside its JSON (non-enumerable, so the published JSON is unchanged), and the runtime checks a command's input, output and declared errors' data with it, awaiting an async schema. Stored state checks each `put` with its key's own schema, so a key may be declared with a Valibot schema (its `default` read for a key never written); `defineServer` refuses an async state schema, and a `put` whose `validate` answers a Promise throws and stores nothing. `openState(kv, declaration)` takes no validator: no host or cell installs one, so a fragment's Worker carries the checkers its own schemas need. `s.*` is unchanged; its `validate` calls `@cfworker/json-schema` directly. The devkit adds `schemaVendorsOf(fragment)` and `checkersIn(bundle)`, the checkers a fragment's schemas need and those a bundle carries.
- 297444f: The host reads `?token=` only in a WebSocket's address. Every other request needs `Authorization: Bearer`: with a token in its address it gets a 401. `bearer` reads the header only; `socketBearer` also reads the address.
- 06b3ece: Typed stored state (statewalker-root#1027, ADR fragment-declaration-api, amendment "typed stored state"): `defineServer(methods, { state })` declares a server part's stored state with `s.*` schemas, and its methods reach it as `ctx.state`, typed (`ServerOf<Api, typeof state>`, `ServerContext<typeof state>`): `get` (a key never written reads its schema's `default`, typed without `undefined`), `put` (checked against the schema by the host's validator: a mismatch throws and stores nothing), `delete`, and `state.map(name)` for a family of keys declared `s.map(schema)`, stored as `<name>/<sub>`. Keys keep their names and JSON values. The builders type a `default` (`s.integer({ default: 0 })`), `s.json<T>(schema, { default })` takes one, and `stateDeclarationOf(server)` reads a declaration. `@statewalker/core.host/testing` adds `serverInstance(server, stored)`, a server part on its own over seeded stored state.
- 447d8b1: A view type's typed change can name the open objects it reloads (statewalker-platform#554): `on` takes `changeWhen(Token, (payload, params) => boolean)` beside a plain token, and the hub reloads only the objects whose filter accepts the change's payload and their params (`reloadsOn`, `ViewChange`, `ChangeFilter` in `@statewalker/core.sdk/views`).
- 6b199ad: A view type says where its views would like to open: `viewType({ place })` takes one wish or a list, a zone (`main`, `side`, `aside`, `floating`) or a side of another view type's open view, and the page uses the first that can be met. The hub sends every surface its view type's name, and its `place`, at `/surface`.
- 6b9901d: Typed results and error envelopes on every wire (statewalker-root#1006, ADR fragment-declaration-api, point 10). The JSON API, a command's routes and the edge answer every failure `{ error: { code, message, data? } }` (it was `{ error: <message> }`): a command's failure with its code and status (`invalid-input` 400 with `data.problems`, a declared code 422, `internal` 500), a refusal with the code of its status (`bad-request`, `unauthenticated`, `forbidden`, `not-found`, `method-not-allowed`). The OpenAPI document gives each http-exposed command its `200` (its output), `400`, `422` (`oneOf` its declared errors' envelopes), `500` and `403`. MCP tools carry their `title`, an `outputSchema` (a non-object output wrapped as `{ result }`) and their declared codes in the description; a result is `structuredContent`, a failure `isError` with `structuredContent: { code, data }`. core.sdk's `failureOf(body, status)` turns a failed reply into a `CommandFailure`; `testApplication`, the devkit's clients and the page throw it, with `code`, `data` and `status`.
- 7f1f769: An owner can invite people to their workspace, where the host's keeper allows it (`AUTH_INVITES=1`). View > Team makes a link for one person, with a role and a time limit; the Invitations view tells what became of each and cancels one.
  
  - `POST /auth/invite`, `/auth/invited` and `/auth/decline`. The host signs the link and gives it to the owner's own page only: an agent, or the code of a runtime, cannot make one. The runtime keeps a record without the link. Taking the link gives the person the role it was made for.
  - `Members.invites` and `Members.cancelInvite` (`@statewalker/core.sdk`), for fragments; the runtime methods `invites` and `cancelInvite`.
  - The page of an invited person says who invites them and to what, with Join and Decline.
  - The page of a workspace opens for the people it is shared with. Before, it started for its owner only.
  - A refusal with status 409 or 410 now has the code `conflict` or `gone`.

### Patch Changes

- 3c1419c: The fragment declaration API as amended on 2026-12-21 (statewalker-root#1018, ADR fragment-declaration-api), beside the forms already there:
  - `declare(ID)` gives a fragment's local keys (`k("greet")`); `./schema` holds the plain-JSON `s.*` builders (JSON Schema 2020-12 that is also a Standard Schema, `Infer`, `s.json<T>`), and `s.from(schema, toJsonSchema)` or `declare(ID, { toJsonSchema })` takes a Valibot or zod 4 schema. core.sdk depends on no schema library.
  - `forward(...names)` builds the adapter to the fragment's own server part, checked by `ServerOf<Api>` (frozen, no `then`); `withServer(runtime, server, { version })` pairs halves built alone; `contributes` may be an array, read by `declaredContributions`; settings declared inline (`settings: {…}`), read with `ctx.setting<T>(key)` (the key is not yet checked against the declaration); `version` is optional (the package's).
  - Transparent commands: `via(Adapter, "method")` declares a command that only forwards; `failed(code, data)` and `isFailed` carry a declared error across RPC; `ctx.command(Token)`, `ctx.commands(api)`, `callOf`, `commandsOf`, `isFail` and `.settle()` call commands as typed functions.
  - `instancesOf<S>(ctx)` reaches a server part's own keyed instances, typed.
- c9df45d: The fragment declaration API beside the old one (statewalker-root#1004, ADR fragment-declaration-api): `commandToken(id, { title, input, output, errors, … })` takes plain JSON Schema or Standard JSON Schema objects (Valibot, zod 4, TypeBox, ArkType), converted once to plain JSON Schema 2020-12 (a refinement or a transform throws), its handler's types inferred; `command(Token, run, { title?, menu? })` with its menu items; `adapter(Token, factory)` created for each caller, reached as `ctx.get(Token)` (the caller crosses fragments; `workspace.require` acts as the runtime); `Ctx` (`get`, `t`) for handlers, views' `load` and actions; `viewType({ title, icon, on })`, `changeToken`, `changed` and `reloadOn`; `fail(Token, code, data)` and `CommandFailure`; `defineServer(methods, { workflows })` and `workflow(fn)`, the fragment's `bindings.workflows` derived from them; `contractProblems` for contract tests; the runtime token `Texts`. `validate(schema, value)` runs `@cfworker/json-schema` and answers problems `{ at, message }` in place of the hand-written subset's lines; `JsonSchema` takes any keyword. The old forms (`commandToken<A, R>` without a title, `command(token, run, title)`, `f.server` and `f.for` in `contributes`, hand-written `bindings.workflows`) stay, deprecated.
- e76cd4f: The edge narrows the caller's token to the runtime it calls (`forRuntime`, `@statewalker/core.sdk/access/tokens`), on every route and WebSocket, so what runs in a runtime cannot use its callers' tokens at another. A token sent to `revoke` stays at the edge: the runtime gets the id that revokes it. `authorizeProfileWrite` takes the runtime that writes. A sealed token, which cannot be narrowed, is a 401.
- fbf0c3b: With no page open to unlock the vault, the error says that its owner has to open the application: anybody else who uses the workspace could not unlock it.
- ff959f3: Workflows by value (ADR fragment-declaration-api, amendment of 2026-12-21; statewalker-root#1026). A server method names a Workflow by the value its server part declares, never by its name: `ctx.jobs.start(Flow, { title, params })` and `workflowOf(ctx, Flow)`, the value found by identity among the declared ones (one not declared throws). The handle types the call: its params (a `WorkflowEntrypoint<P>` class's by its generic, `workflow(fn)`'s by its `WorkflowRun<P, S>` argument) and its result, inferred into `WorkflowHandle<P, O>`, so `status().output` is typed (`WorkflowParams`, `WorkflowOutput`, `WorkflowOf`). Breaking: the string forms are removed, `jobs.start("name", …)` and the context's Workflows by name (`ctx.workflows.<name>`, `workflows["name"]`); `ServerContext.workflows` is now `ServerWorkflows`, reached through `workflowOf`. A Workflow's name, its key in `defineServer(methods, { workflows })`, stays its identity on the hosts and in the jobs and instances that store it: each fragment's contract test records the names.
- Updated dependencies [e22d5d6]
- Updated dependencies [3c1419c]
- Updated dependencies [6f04cf7]
- Updated dependencies [406e42d]
- Updated dependencies [d9eca5b]
- Updated dependencies [9e99dc2]
- Updated dependencies [a392c9d]
- Updated dependencies [4eb4072]
- Updated dependencies [2644e21]
- Updated dependencies [aae07d5]
- Updated dependencies [c9df45d]
- Updated dependencies [6b517ba]
- Updated dependencies [a21c2b1]
- Updated dependencies [2d3f975]
- Updated dependencies [b5dad27]
- Updated dependencies [297444f]
- Updated dependencies [70cf1f6]
- Updated dependencies [c77dda1]
- Updated dependencies [020efa4]
- Updated dependencies [2046585]
- Updated dependencies [41c9fb1]
- Updated dependencies [78b2326]
- Updated dependencies [0c50753]
- Updated dependencies [3a70700]
- Updated dependencies [315dd96]
- Updated dependencies [6342ebe]
- Updated dependencies [36505e5]
- Updated dependencies [56dd0c8]
- Updated dependencies [6af4e94]
- Updated dependencies [447ada6]
- Updated dependencies [5df17aa]
- Updated dependencies [5a414ad]
- Updated dependencies [f53d52a]
- Updated dependencies [0322780]
- Updated dependencies [ded7ce3]
- Updated dependencies [297444f]
- Updated dependencies [e76cd4f]
- Updated dependencies [06b3ece]
- Updated dependencies [447d8b1]
- Updated dependencies [6b199ad]
- Updated dependencies [89a7782]
- Updated dependencies [6b9901d]
- Updated dependencies [ff959f3]
- Updated dependencies [7f1f769]
  - @statewalker/core.sdk@0.1.0
