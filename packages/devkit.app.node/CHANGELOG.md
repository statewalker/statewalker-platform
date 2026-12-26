# @statewalker/devkit.app.node

## 0.1.0

### Minor Changes

- 1c1019d: The archive store and repository versions (statewalker-root#980). `ArchiveStoreCell` (one `STORE` object per host) keeps fragment archives by id and content hash, checks each half's hash on upload, and refuses to remove an archive an app runtime has installed, naming the runtimes. The runtime configuration gains a host-written `resolved` section, an optional field of format 2 (the previous release ignores it), whose set is the runtime's repository version (`describe().repository`). The store has a scope per owner until the publish policy is decided. `install` resolves a fragment from the store, `upgradeFragment` moves it to another archive, and `remove` releases it. The runtime answers `archives`, `uploadArchive` and `removeArchive`. `runtimeWorker` gives `ArchiveStoreDO` (`ARCHIVE_STORE_OBJECT`), the in-process host binds it, and the devkit's workerd host binds what an application's `wrangler.jsonc` binds. `install` is now async.
- 5723ec7: They run on CellB 0.31.2, which closes a host while its objects write with no error, so the platform's patch of CellB 0.30 is gone.
  
  - Data a host kept with CellB 0.30 opens as before and stays in its storage format; CellB logs one warning that this format is deprecated. New data is kept in workerd's format.
  - There is no way back in place: CellB 0.30 fails on data that 0.31 opened once. Keep a copy of a server's data before updating it.
  - A Worker's modules see workerd's `import.meta`: before the compatibility date 2026-11-17 it has no `url`.
  - An application's own server, and the browser host, reach models and services on this machine and its network, as before: CellB 0.31 allows public addresses only by default.
  - A Worker in a browser finds the origin's private file system through `core.host.browser`: its `navigator` is workerd's now, which has no `storage`.
- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- 93eaf6a: Fragment archives (statewalker-root#979): `buildFragmentArchive` builds one fragment alone into `fragment.json` plus a module per half (runtime, server, client) with content hashes. Platform modules (`@statewalker/core.*` and fragments' `/api` entries) stay imports that the host's shared-modules map must provide; other libraries are bundled. `buildSharedModules` builds that map with each module's imports, and `modulesFor` gives one code id only the modules it reaches. `buildRepositoryArchives` builds a set of fragments against one map; `pnpm run archives` runs it over `fragments/`.
- 75919ce: The fragment supervisor on workerd (statewalker-root#981). `runtimeWorker(catalog, { shared })`, given the host release's shared modules, makes `FragmentDO` a supervisor: an instance whose app runtime installed its fragment from the archive store loads one dynamic worker, code id `<fragment id>@<server hash>`, and runs the server half in a facet that holds the fragment's storage, restarted on the new code at an upgrade with its storage kept, deleted by a purge. The supervisor keeps the envelope and access checks, the alarm, the key registry and the purge (`FragmentCell`'s new `loaded` port; `ServerFacetCell` and the `./facet` entries of core.host and core.host.workerd run the facet's side). The facet's env holds only the `LOADER` forwarding stub (`LoaderForward`) for a fragment whose archive declares `bindings.loader`, which `buildFragmentArchive` now writes. The runtime answers `resolvedOf` to its instances. The devkit's workerd host passes the variables of an application's `wrangler.jsonc`.
- 54c136f: A platform in the browser tab needs no login, and a deployment has no development sign-in.
  
  - The tab's worker signs its own page in (`POST /auth/local`, answered by `serveBrowserHost` and never by the application's Worker). It no longer sets `AUTH_DEV`.
  - `buildWorkerd()` and `buildCloudflare()` leave `POST /auth/dev-login` out of the Worker, so `AUTH_DEV` opens nothing there. `{ devLogin: true }` keeps it: `runOnHost` and `serve` build with it. A deployment that relied on `AUTH_DEV` gets invite links instead (`statewalker-invite`).
- 2046585: A fragment's Durable Objects ask its app runtime (statewalker-root#942): the runtime half answers with `f.answer((op, args) => …)`, the server half asks with `ctx.ask(op, args)`, and the objects reach the runtime's internal `objectCall` (also over `RUNTIME_SERVICE` on Cloudflare). `FragmentLink.answer` and `ServerContext.ask` are new and required, so a hand-made link or context in a test needs them. Cloudflare's `cloudflareConfig` declares a fragment's object classes in its own Worker (bindings, a migration per class, `nodejs_compat`), and `fragmentWorker` binds them as `ctx.objects`; the devkit's workerd and Cloudflare builds put an imported `.wasm` beside the Worker as a module, workerd's configuration binds the catalog's objects, and the browser's wrangler configuration declares them.
- a466cbb: The page's build writes the workers and the WebAssembly modules a bundled package names by `new URL("…", import.meta.url)` beside its chunks, and points the package's URLs at them. A client half may now import such a package directly; `vendor` stays for files a page loads by a path of its own.
- 9fdb4af: The app runtime's supervisor (statewalker-root#982): `runtimeSupervisor(release)` in core.host.workerd's `./worker` loads one dynamic worker per repository version (`runtime@<repository version>`) and runs the app runtime in a facet, so a fragment found only in the archive store installs into a running runtime, upgrades and leaves without a host restart. `RuntimeCell` takes a `RepositoryPort` (its fifth argument; `WorkerOptions.repository`), applies a change that needs new code with `settle`, takes a list of ids in `install`, and fails a removed fragment's command as `contribution-removed`. The devkit builds the host release's runtime modules (`buildRuntimeRelease`, `RELEASE_SPECIFIERS`, `appBuilder`'s `runtimeRelease`).
- f53d52a: An application can ship files for a fragment's server part, such as a model's tables: they are in its folder `shipped/<fragment id>/`, the builds take them to every host, and a fragment that declares `bindings: { shipped: true }` reads its own with `ctx.shipped.read(file, range?)`.
- 0322780: People sign in to a host with a key of their own, without a password.
  
  - The host's keeper makes a one-time invite link for a name (`statewalker-invite`, in devkit.app.node). The person's browser makes a key pair, takes the name with it, and signs in by itself from then on. A link made with `--recover` replaces a lost key.
  - A deployment names its address in `AUTH_HOST` (`app.example.org`). Without it, people sign in only on the host's own machine.
  - The edge answers `POST /auth/challenge`, `/auth/enroll` and `/auth/sign-in`. `/.well-known/host.json` names the sign-in as `auth.signIn`.
  - `@statewalker/core.sdk/access/sign-in` has the person's side (`proofOf`, `inviteLink`, `inviteIn`), and `access/tokens` the host's (`issueInvite`, `readInvite`, `issueChallenge`, `readChallenge`).
  - The page shows a sign-in screen on a host without the development login. Its runtime is the signed-in person's, unless the address names another.
  - A runtime is created only under the name of the person who creates it, or of one of their teams. Before, any signed-in user could take an address under somebody else's name.
- ded7ce3: Standard Schema is the validation API (statewalker-root#1031, ADR fragment-declaration-api, amendment of 2026-12-21): every check calls the schema's own `~standard.validate`. `validate(schema, value)` asks the schema (plain JSON Schema with no `~standard` as `s.json`) and throws for an async one, which `validateAsync` awaits. A command token keeps each schema's `~standard` beside its JSON (non-enumerable, so the published JSON is unchanged), and the runtime checks a command's input, output and declared errors' data with it, awaiting an async schema. Stored state checks each `put` with its key's own schema, so a key may be declared with a Valibot schema (its `default` read for a key never written); `defineServer` refuses an async state schema, and a `put` whose `validate` answers a Promise throws and stores nothing. `openState(kv, declaration)` takes no validator: no host or cell installs one, so a fragment's Worker carries the checkers its own schemas need. `s.*` is unchanged; its `validate` calls `@cfworker/json-schema` directly. The devkit adds `schemaVendorsOf(fragment)` and `checkersIn(bundle)`, the checkers a fragment's schemas need and those a bundle carries.
- 0714178: An application's page, and a fragment's archive, can use a package whose modules import a stylesheet (Observable's inputs): the build leaves the stylesheet out instead of failing. The page's styles have those of a live cell in a note.
- 7f1f769: An owner can invite people to their workspace, where the host's keeper allows it (`AUTH_INVITES=1`). View > Team makes a link for one person, with a role and a time limit; the Invitations view tells what became of each and cancels one.
  
  - `POST /auth/invite`, `/auth/invited` and `/auth/decline`. The host signs the link and gives it to the owner's own page only: an agent, or the code of a runtime, cannot make one. The runtime keeps a record without the link. Taking the link gives the person the role it was made for.
  - `Members.invites` and `Members.cancelInvite` (`@statewalker/core.sdk`), for fragments; the runtime methods `invites` and `cancelInvite`.
  - The page of an invited person says who invites them and to what, with Join and Decline.
  - The page of a workspace opens for the people it is shared with. Before, it started for its owner only.
  - A refusal with status 409 or 410 now has the code `conflict` or `gone`.

### Patch Changes

- 020efa4: A member can leave a workspace from View > Team, and Settings > You says who this browser signs in as and signs it out.
  
  - `Members.leave` (`@statewalker/core.sdk`): a member gives up their own access. Refused to the owner, to an agent, and to somebody who is here through a team.
  - Signing out deletes this browser's key, the only one that opens the name: it asks first.
  - A page whose person has no access any more says so, and offers their own workspace. Before, it said that the server was not answering, and kept trying.
  - The local server (`pnpm serve`) closes a page's connections when the runtime ends them, as the deployed host does.
- 0714178: The page's server answers the origins untrusted code runs on (`sbx-<id>.localhost`) with files only, under a policy that allows no network, frames or workers: the API, the login and the runtimes' connections are not there.
- 6768434: The browser build sets `nodejs_compat_do_not_populate_process_env` beside `nodejs_compat`, so CellB keeps the Worker's variables out of `process.env`.
- 6342ebe: The deprecated declaration API is gone (statewalker-root#1014, ADR fragment-declaration-api): every fragment and application already uses the recommended forms.
  - `commandToken<A, R>(id, meta)` without schemas and without a title no longer compiles: a token's types come from its `input`/`output` schemas, and it has a `title`.
  - `command(token, run, "Title")` is gone: the title is the token's, or `{ title }`.
  - `contributes` is an array only; the function form and the link's `server`, `for`, `instance`, `setting` and `answer` are gone. A start hook gets `(scope: Ctx, f)` with `f.id` and `f.on`, and reaches its server part through its adapter, `scope.get(Token)`.
  - A fragment's `version` comes from its package (`withServer(…, { version })`); hand-written `bindings.workflows` and `reloadOn` are gone: Workflows are the server part's (`defineServer(…, { workflows })`).
  - An undeclared throw in a command always answers `internal` ("Something went wrong"); the `declaresContract` exception is gone.
  - `workspace.require` of a fragment's gateway throws: reach it as a caller with `ctx.get(Token)` (or `requireFor(token, caller)` in the runtime).
- 6b9901d: Typed results and error envelopes on every wire (statewalker-root#1006, ADR fragment-declaration-api, point 10). The JSON API, a command's routes and the edge answer every failure `{ error: { code, message, data? } }` (it was `{ error: <message> }`): a command's failure with its code and status (`invalid-input` 400 with `data.problems`, a declared code 422, `internal` 500), a refusal with the code of its status (`bad-request`, `unauthenticated`, `forbidden`, `not-found`, `method-not-allowed`). The OpenAPI document gives each http-exposed command its `200` (its output), `400`, `422` (`oneOf` its declared errors' envelopes), `500` and `403`. MCP tools carry their `title`, an `outputSchema` (a non-object output wrapped as `{ result }`) and their declared codes in the description; a result is `structuredContent`, a failure `isError` with `structuredContent: { code, data }`. core.sdk's `failureOf(body, status)` turns a failed reply into a `CommandFailure`; `testApplication`, the devkit's clients and the page throw it, with `code`, `data` and `status`.
- Updated dependencies [e22d5d6]
- Updated dependencies [4fab289]
- Updated dependencies [3c1419c]
- Updated dependencies [6f04cf7]
- Updated dependencies [1c1019d]
- Updated dependencies [5723ec7]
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
- Updated dependencies [5c37bd1]
- Updated dependencies [9fdb4af]
- Updated dependencies [6768434]
- Updated dependencies [447ada6]
- Updated dependencies [5df17aa]
- Updated dependencies [5a414ad]
- Updated dependencies [f53d52a]
- Updated dependencies [0322780]
- Updated dependencies [ded7ce3]
- Updated dependencies [95d10f0]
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
  - @statewalker/core.host.workerd@0.1.0
  - @statewalker/core.host.node@0.1.0
