---
name: add-adapter
description: Add an adapter to a StateWalker platform fragment: its gateway to its own server part (adapter(Token, forward(...)), checked by ServerOf), a composing adapter, a typed service on a mount, a project or a resource (provide), a storage backend that mounts a new kind of storage (registerFilesBackend), or entries of another fragment's adapter. Use when commands or views need state, a fragment must offer others a service, resources need a new capability, or a storage must attach.
---

# Add an adapter

An **adapter** is what the runtime half offers under an **adapter token**, found by token, never by import: `ctx.get(Bookmarks)` in a command or a view, `resource.require(FileContent)` on a handle. Adapters are the only code that calls a fragment's server part; commands and views call adapters. Adapter tokens are TypeScript types only (no schema): adapters run in process and may carry values that are not cloneable. The guide's page is `docs/guide/03-adapters.md` (and `07-runtime-and-server-rpc.md` for the RPC); the rules are `docs/guide/10-for-agents.md`. The words: a **Mount** is where a storage attaches (`resource://<mountPoint>/…`); a **Project** is a folder with `.project/manifest.json` or a declared one (`project://<name>`); `ProjectChanges` (`@statewalker/system.files/api`) is the change stream of the projects' files.

Pick one branch:

- **The fragment's own gateway** to its server part (the usual case): steps A.
- **A composing adapter**, more than a forward (combines calls, reads a setting, uses other adapters): steps A, with step A3's second form.
- **A service or a capability on a handle** (a mount, a project, a resource by MIME type): steps B.
- **A storage backend** (a new kind of storage a mount can attach, like S3): steps C.
- **Entries of an adapter another provides** (the runtime's `Jobs`: a fragment's own jobs in the Jobs views): steps D.

## A. The fragment's gateway to its server part

Model: `.claude/skills/create-fragment/template/src/{api,server,index}.ts`; `fragments/org.statewalker.hello` (`Greeter`).

1. **Interface and token** in `src/api.ts`: every method answers a promise (it is an RPC), its arguments and result cloneable; a method that may answer a declared error says so with `Failed`:

   ```ts
   export interface BookmarksApi {
     list(): Promise<BookmarkList>;
     /** `failed("exists")` when `url` is bookmarked already. */
     add(url: string, title: string): Promise<BookmarkList | Failed<"exists", { url: string }>>;
     /** `failed("not-found")` when no bookmark has `url`. */
     remove(url: string): Promise<BookmarkList | Failed<"not-found", { url: string }>>;
   }
   export const Bookmarks = adapter<BookmarksApi>("bookmarks");
   ```

   (`adapter` from `declare(ID)`; `Failed` is `import type` from `@statewalker/core.sdk`.) Done when the interface says every method its users call.

2. **Red.** A test through a command that uses it, on the test application ([TESTING.md](../create-fragment/TESTING.md)): the command's result, and that it acts as the caller (a member's call sees what that member may see; a job it starts is theirs, as `fragments/org.statewalker.hello/tests/adapters.test.ts` checks). Done when it fails because nothing provides the token.

3. **Declare it** in `src/index.ts`'s `contributes`, and its server side in `src/server.ts` (`add-server-part`):

   ```ts
   adapter(Bookmarks, forward("list", "add", "remove")),
   ```

   `forward` lists the names (types are erased at run time; a missing or extra name is a type error against the interface). The gateway acts as each call's caller, is frozen, answers no `then` (so `await ctx.get(Bookmarks)` is the adapter) and refuses a name it does not list. In `server.ts`, `methods satisfies ServerOf<BookmarksApi>` checks the other side.

   A **composing adapter** is a factory instead; its link `f` gives `f.server` (as the caller), `f.instance(key).server` (a keyed instance), `f.setting(key)`, `f.publish(ChangeToken, payload)`, and `f.asRuntime().server` (as the runtime, written out, only for the fragment's own background work). Return an object of your own methods, never `f.server` itself (a Proxy that answers `then`). From `packages/core.sdk/tests/declaration-types.test.ts`:

   ```ts
   adapter<Greeter, typeof server, { greeting: string }>(Greeter, (f) => {
     // …
     return { greet: (name) => f.server.greet(name) };
   });
   ```

   Done when step 2's test passes.

4. **Other fragments.** A fragment that uses the token lists it in `requires` and calls `ctx.get(Token)`: the adapter acts as that command's caller (the caller crosses fragments). Done when a test of another fragment's command reaching it passes, as hello's `tests/adapters.test.ts`.

## B. A service on a handle

Models: `fragments/system.files/src/adapters.ts` (`ProjectFiles` per mount, `FileContent` per resource), `fragments/org.statewalker.markdown/src/adapters.ts` (`Outline` for `text/markdown` resources, `RecentNotes` per workspace).

1. **Token** in `src/api.ts`: the interface and `export const Outline = adapter<Outline>("outline")` (from `declare(ID)`). Done when the interface says every method its users call.

2. **Red.** A test that reaches it the way a user does: through a command of this fragment that uses it (`ctx.workspace.resource(uri).require(Outline)`), on the test application. An adapter over projects' files needs `system.files` and a mount: write the files with `system.files/write` (`{ uri, text }`) first. Done when it fails because nothing provides the token.

3. **Provide it** in `contributes`:

   ```ts
   provide(Outline, {
     level: "resource",
     mime: ["text/markdown"],          // or extensions: [".md"]; absent: every handle of the level
     create: (resource) => ({ headings: async () => … }), // undefined declines this handle
   }),
   ```

   `create` gets the handle (`Workspace`, `Mount`, `Project` or `Resource`) and builds on other adapters of it (`resource.require(FileContent)`); `resource.memo(key, fn)` keeps a value until the resource changes. A fragment that uses another's token lists it in `requires`. Done when step 2's test passes.

4. **What callers see.** A provider gives every caller the same object, so a method answering for a caller takes `{ caller }` in its options (as `Projects.list({ caller })` and `ProjectChanges.subscribe(listener, { caller })` do; a command passes `ctx.caller`) and returns only what that caller may read. Done when a test with a member who may not see a path (`setRules` with `mode: "hidden"`, as `fragments/org.statewalker.search/tests/workerd.test.ts` sets them) shows it missing.

## C. A storage backend

Models: `fragments/system.s3/src/backend.ts` (its `./backend` entry), `packages/core.host.node/src/backends.ts` (`node`), `packages/core.sdk/src/files/backends.ts` (the registry and `sqlite`). A declared `bindings.backends` entry is planned (ADR *fragment-declaration-api*, amendment 2026-12-21); until it lands, register as below.

1. **Name the spec.** A mount declares its storage: `{ name: "bucket", files: { backend: "<backend>", root?, …options } }`. Options are the backend's own (in `api.ts`, as `S3Connection`); a secret is written `vault:<key>` and the user's vault fills it per call. Done when the options type is in `api.ts`.

2. **Red.** A test application that imports the backend's module and creates a runtime with a mount of it, as `fragments/system.files/tests/app.ts` does (`registerFilesBackend("unwatched", …)`, then `mounts: [{ name: "bucket", files: { backend: "unwatched", root } }]`): a file written through `system.files/write` is read back, listed, and found again after `h.sleep()`. Done when it fails with `No files backend "<backend>" on this host`.

3. **Register it** in `src/backend.ts`, exported as the package's `./backend` (in `package.json` `exports` and `tsdown.config.ts`):

   ```ts
   import { registerFilesBackend } from "@statewalker/core.sdk/files";
   registerFilesBackend("<backend>", async (spec, { storage }) => newFilesApi(spec));
   ```

   It returns a `FilesApi` (`@statewalker/webrun-files`); `storage` is the files fragment's own SQLite. A backend that can see outside changes registers a watcher too (`registerFilesWatcher`). It runs in every host's Worker: only APIs workerd and a browser's Worker have. A bare import registers it, so `package.json` lists the module in `sideEffects` (`["./src/backend.ts", "./dist/backend.js"]`, as `system.s3` has it, in place of `false`), or a bundle drops it. Done when step 2's test passes.

4. **Let people mount it.** Provide its kind: `provide(StorageTypes, { level: "workspace", create: () => type })` (`@statewalker/system.files/api`, `StorageType`; models in `fragments/system.files/src/storage-types.ts`). `parameters` is its form, `toSpec` and `fromSpec` turn the values into the spec and back. A `password` parameter arrives in `toSpec` as its `vault:` reference: keep it in the spec as it is. Mark `identity` each parameter that says which store or account it is. The form, the vault, the mount, Configure and Reconnect are system.files'. Its texts in other languages are the sidecar's `storages.<id>.…` keys. Done when `mount-storage` with `values` mounts it in a test, and the spec in `describe` holds no secret.

5. **Enable it in an application**, as `apps/files` does (`tests/backends.test.ts` there checks each): its `src/hosts/backends.ts` imports `@statewalker/<fragment>/backend`; each `src/hosts/entry-*.ts` imports `./backends.ts` (the Worker hosts); `scripts/build.ts` gives its `HostApp` `backends: () => import("../src/hosts/backends.ts")` (the hosts in this process, `node` and `serve node`, never load an entry); and `tests/scenario.test.ts`, like every in-process test with such a mount, imports `../src/hosts/backends.ts`. Done when the application's hosts run a scenario step on such a mount (`run-on-hosts`).

## D. Entries of an adapter another provides, from `start`

Some adapters collect entries from many fragments: the runtime's `Jobs` lists each fragment's own jobs beside its Workflows' (`Jobs.provide(source)`, core.sdk's `JobSource`). Model: `fragments/org.statewalker.fsm-process/src/jobs.ts` (its runs as jobs); the smallest is `fragments/system.jobs/tests/source-stand-in.ts`.

1. **Red.** A test through the collecting fragment's commands (for jobs, system.jobs' `ListJobs`, `GetJob`, `CancelJob`), on a test application with both fragments (`fragments/org.statewalker.fsm-process/tests/jobs/app.ts`). Done when it fails because your entries are missing.

2. **Provide from the runtime half's `start`**, synchronously, and return what `provide` returns, so a replaced workspace drops it:

   ```ts
   start: (scope, f) =>
     scope.workspace.registry.has(Jobs.id)
       ? scope.workspace.require(Jobs).provide({ fragment: ID, list, get, cancel, onChange })
       : undefined,
   ```

   The runtime accepts it only during your own `start` and only under your own id: a provide anywhere else throws. Leave the token out of `requires` when the fragment works without it. Done when step 1's test passes.

3. **As the caller.** Every method gets `{ caller }`: resolve them as your commands do (`scope.runtime.principal({ caller })`, `Access.of({ caller })`) and narrow by your own rules (a path rule hiding an entry hides it); the collecting adapter then applies its own rules (for jobs: the starter and admins see, an agent cancels only its own) on what you answer. Never widen: answer the entry asked for and no other. Done when tests show another member, and another agent, refused.

4. **Changes.** Tell `onChange` listeners where your own views refresh, and at each read (what moved since the last look; an `ended` once). Done when the collecting fragment's views go stale as your entry changes.
