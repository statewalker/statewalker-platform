# @statewalker/core.host.workerd

## 0.1.0

### Minor Changes

- e22d5d6: Access lists and path rules hold people's keys, not their names.
  
  - A session token carries the public key its user signed in with, as `key:<public key>` beside their teams (`principalOf`, `@statewalker/core.sdk/access/sign-in`).
  - `share`, `Members.set` and `setRules` look a name up and keep its key. `Members.list` still gives names. A name nobody has is refused with a 404; the Team view says to send an invite link first.
  - **Breaking:** for someone who signed in with a key, an access list entry with their user name gives nothing, and a path rule with it only narrows. On a deployment that moves from the development login to invite links, share each runtime again after people have joined.
  - When a name gets a new key, its own runtimes stay with it. What others shared with it has to be shared again.
  - `setRules` returns a promise inside a runtime.
- 4fab289: An alarm port for the Worker shells (statewalker-root#995): `runtimeWorker(catalog, { alarms })` and `fragmentWorker(fragment, { alarms })` take `alarms({ ctx, env, kind })`, which returns the `{ set, delete }` port an app runtime's window and an instance's `ctx.alarm` use instead of the object's own `ctx.storage` alarm. A supervisor that runs these classes in a Durable Object facet, which cannot set alarms, passes a port that reaches the supervisor. Without the option, nothing changes.
- 1c1019d: The archive store and repository versions (statewalker-root#980). `ArchiveStoreCell` (one `STORE` object per host) keeps fragment archives by id and content hash, checks each half's hash on upload, and refuses to remove an archive an app runtime has installed, naming the runtimes. The runtime configuration gains a host-written `resolved` section, an optional field of format 2 (the previous release ignores it), whose set is the runtime's repository version (`describe().repository`). The store has a scope per owner until the publish policy is decided. `install` resolves a fragment from the store, `upgradeFragment` moves it to another archive, and `remove` releases it. The runtime answers `archives`, `uploadArchive` and `removeArchive`. `runtimeWorker` gives `ArchiveStoreDO` (`ARCHIVE_STORE_OBJECT`), the in-process host binds it, and the devkit's workerd host binds what an application's `wrangler.jsonc` binds. `install` is now async.
- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- 75919ce: The fragment supervisor on workerd (statewalker-root#981). `runtimeWorker(catalog, { shared })`, given the host release's shared modules, makes `FragmentDO` a supervisor: an instance whose app runtime installed its fragment from the archive store loads one dynamic worker, code id `<fragment id>@<server hash>`, and runs the server half in a facet that holds the fragment's storage, restarted on the new code at an upgrade with its storage kept, deleted by a purge. The supervisor keeps the envelope and access checks, the alarm, the key registry and the purge (`FragmentCell`'s new `loaded` port; `ServerFacetCell` and the `./facet` entries of core.host and core.host.workerd run the facet's side). The facet's env holds only the `LOADER` forwarding stub (`LoaderForward`) for a fragment whose archive declares `bindings.loader`, which `buildFragmentArchive` now writes. The runtime answers `resolvedOf` to its instances. The devkit's workerd host passes the variables of an application's `wrangler.jsonc`.
- b5dad27: Keyed fragment instances (statewalker-root#954): a fragment reaches further instances of itself, `<app runtime>/<fragment id>:<key>`, from its runtime half (`f.instance(key).server`) and its server methods (`ctx.instances`: `main`, `get`, `keys`, `delete`; `ctx.key`). Each keeps its own storage and alarm; the main instance registers every key, and its purge, the runtime's removal, export and import walk them. `ServerContext.instances` is new and required, so a hand-made context in a test needs it.
- 2046585: A fragment's Durable Objects ask its app runtime (statewalker-root#942): the runtime half answers with `f.answer((op, args) => …)`, the server half asks with `ctx.ask(op, args)`, and the objects reach the runtime's internal `objectCall` (also over `RUNTIME_SERVICE` on Cloudflare). `FragmentLink.answer` and `ServerContext.ask` are new and required, so a hand-made link or context in a test needs them. Cloudflare's `cloudflareConfig` declares a fragment's object classes in its own Worker (bindings, a migration per class, `nodejs_compat`), and `fragmentWorker` binds them as `ctx.objects`; the devkit's workerd and Cloudflare builds put an imported `.wasm` beside the Worker as a module, workerd's configuration binds the catalog's objects, and the browser's wrangler configuration declares them.
- 56dd0c8: Workflows of fragments loaded at run time (statewalker-root#983). A host declares one Workflow, `FRAGMENT_WORKFLOW`, and exports its class, `FragmentWorkflow`, which `runtimeWorker(catalog, { shared })` gives; every fragment installed from the archive store then has `ctx.workflows` and `ctx.jobs`, with no configuration of its own. An instance finishes on the archive it started with; an upgrade reaches the instances created after it. New in core.sdk: `loadedWorkflowScopeOf`, `serverWorkflowsOf`, `WorkflowCode`, and the `code` option of `scopedWorkflow`. A host's `LoadedServer` now names its archive (`code`), and `FacetHost` answers `workflowCall` and `jobStart`.
- 9fdb4af: The app runtime's supervisor (statewalker-root#982): `runtimeSupervisor(release)` in core.host.workerd's `./worker` loads one dynamic worker per repository version (`runtime@<repository version>`) and runs the app runtime in a facet, so a fragment found only in the archive store installs into a running runtime, upgrades and leaves without a host restart. `RuntimeCell` takes a `RepositoryPort` (its fifth argument; `WorkerOptions.repository`), applies a change that needs new code with `settle`, takes a list of ids in `install`, and fails a removed fragment's command as `contribution-removed`. The devkit builds the host release's runtime modules (`buildRuntimeRelease`, `RELEASE_SPECIFIERS`, `appBuilder`'s `runtimeRelease`).
- f53d52a: An application can ship files for a fragment's server part, such as a model's tables: they are in its folder `shipped/<fragment id>/`, the builds take them to every host, and a fragment that declares `bindings: { shipped: true }` reads its own with `ctx.shipped.read(file, range?)`.

### Patch Changes

- 5c37bd1: The Worker that `runtimeSupervisor` loads for a runtime with installed fragments reaches only that runtime's fragment instances, its owner's profile and its owner's archives. Each such runtime gets a Worker of its own, and a runtime deleted after its removal window leaves no code or data behind; only its owner can make another one under its name. A runtime with an archive installed before this version does not start, because its owner was not recorded: make one under another name.
- 6768434: `runtimeSupervisor` passes only the text variables the runtime reads (`AUTH_PUBLIC_KEY`, `RUNTIME_REMOVAL_DAYS`) to the Worker it loads, which also runs the runtime halves of installed fragments.
  
  The configuration of a CellB host needs the compatibility flag `nodejs_compat_do_not_populate_process_env` beside `nodejs_compat`, or loaded code reads the Worker's variables from `process.env`.
- 6b9901d: Typed results and error envelopes on every wire (statewalker-root#1006, ADR fragment-declaration-api, point 10). The JSON API, a command's routes and the edge answer every failure `{ error: { code, message, data? } }` (it was `{ error: <message> }`): a command's failure with its code and status (`invalid-input` 400 with `data.problems`, a declared code 422, `internal` 500), a refusal with the code of its status (`bad-request`, `unauthenticated`, `forbidden`, `not-found`, `method-not-allowed`). The OpenAPI document gives each http-exposed command its `200` (its output), `400`, `422` (`oneOf` its declared errors' envelopes), `500` and `403`. MCP tools carry their `title`, an `outputSchema` (a non-object output wrapped as `{ result }`) and their declared codes in the description; a result is `structuredContent`, a failure `isError` with `structuredContent: { code, data }`. core.sdk's `failureOf(body, status)` turns a failed reply into a `CommandFailure`; `testApplication`, the devkit's clients and the page throw it, with `code`, `data` and `status`.
- Updated dependencies [e22d5d6]
- Updated dependencies [3c1419c]
- Updated dependencies [6f04cf7]
- Updated dependencies [1c1019d]
- Updated dependencies [406e42d]
- Updated dependencies [d9eca5b]
- Updated dependencies [9e99dc2]
- Updated dependencies [a392c9d]
- Updated dependencies [4eb4072]
- Updated dependencies [2644e21]
- Updated dependencies [aae07d5]
- Updated dependencies [c9df45d]
- Updated dependencies [75919ce]
- Updated dependencies [6b517ba]
- Updated dependencies [a21c2b1]
- Updated dependencies [2d3f975]
- Updated dependencies [b5dad27]
- Updated dependencies [297444f]
- Updated dependencies [70cf1f6]
- Updated dependencies [c77dda1]
- Updated dependencies [020efa4]
- Updated dependencies [54c136f]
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
- Updated dependencies [9fdb4af]
- Updated dependencies [447ada6]
- Updated dependencies [5df17aa]
- Updated dependencies [5a414ad]
- Updated dependencies [f53d52a]
- Updated dependencies [0322780]
- Updated dependencies [ded7ce3]
- Updated dependencies [297444f]
- Updated dependencies [e76cd4f]
- Updated dependencies [06b3ece]
- Updated dependencies [fbf0c3b]
- Updated dependencies [447d8b1]
- Updated dependencies [6b199ad]
- Updated dependencies [89a7782]
- Updated dependencies [6b9901d]
- Updated dependencies [ff959f3]
- Updated dependencies [7f1f769]
  - @statewalker/core.sdk@0.1.0
  - @statewalker/core.host@0.1.0
