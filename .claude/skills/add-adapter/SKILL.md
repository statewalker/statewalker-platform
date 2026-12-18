---
name: add-adapter
description: Add an adapter to a StateWalker platform fragment: a typed service on the workspace, a mount, a project or a resource (provide), or a storage backend that mounts a new kind of storage (registerFilesBackend). Use when a fragment must offer other fragments a service, give resources a new capability, or attach a storage.
---

# Add an adapter

An **adapter** is what a handle offers under an **adapter token**: `workspace.require(L10n)`, `mount.require(ProjectFiles)`, `resource.require(FileContent)`. A fragment **provides** one for a level (`workspace`, `mount`, `project`, `resource`), optionally only for some resources (by MIME type or extension), and another fragment that `requires` the token uses it without knowing who provides it. The words: a **Mount** is where a storage attaches (`resource://<mountPoint>/…`); a **Project** is a folder with `.project/manifest.json` or a declared one (`project://<name>`, `Resource.project`, the kernel's `Projects` adapter); `ProjectChanges` (`@statewalker/system.files/api`) is the change stream of the projects' files.

Two branches. Pick one:

- **A service or a capability** on a handle: steps A.
- **A storage backend** (a new kind of storage a mount can attach, like S3): steps B.

## A. A service on a handle

Models: `fragments/system.files/src/adapters.ts` (`ProjectFiles` per mount, `FileContent` per resource), `fragments/org.statewalker.markdown/src/adapters.ts` (`Outline` for `text/markdown` resources, `RecentNotes` per workspace).

1. **Token** in `src/api.ts`: the interface and `export const Outline = adapterToken<Outline>(`${ID}/outline`)`. Done when the interface says every method its users call.

2. **Red.** A test that reaches it the way a user does: through a command of this fragment that uses it (`OutlineOf` runs `workspace.resource(uri).require(Outline)`), on the test application ([TESTING.md](../create-fragment/TESTING.md)). An adapter over projects' files needs `system.files` and a mount: write the files with `system.files/write` (`{ uri, text }`) first. Done when it fails because nothing provides the token.

3. **Provide it** in `src/adapters.ts`, spread into `contributes`:

   ```ts
   provide(Outline, {
     level: "resource",
     mime: ["text/markdown"],          // or extensions: [".md"]; absent: every handle of the level
     create: (resource) => ({ headings: async () => … }), // undefined declines this handle
   }),
   ```

   `create` gets the handle (`Workspace`, `Mount`, `Project` or `Resource`) and builds on other adapters of it (`resource.require(FileContent)`); `resource.memo(key, fn)` keeps a value until the resource changes. A fragment that uses another's token lists it in `requires`. Done when step 2's test passes.

4. **What callers see.** An adapter answering for a caller takes `{ caller }` in its options (as `Projects.list({ caller })` and `ProjectChanges.subscribe(listener, { caller })` do) and returns only what that caller may read. Done when a test with a member who may not see a path (`setRules` with `mode: "hidden"`, as `fragments/org.statewalker.search/tests/workerd.test.ts` sets them) shows it missing.

## B. A storage backend

Models: `fragments/system.s3/src/backend.ts` (its `./backend` entry), `packages/core.host.node/src/backends.ts` (`node`), `packages/core.app-runtime/src/files-backends.ts` (the registry and `sqlite`).

1. **Name the spec.** A mount declares its storage: `{ name: "bucket", files: { backend: "<backend>", root?, …options } }`. Options are the backend's own (in `api.ts`, as `S3Connection`); a secret is written `vault:<key>` and the user's vault fills it per call. Done when the options type is in `api.ts`.

2. **Red.** A test application that imports the backend's module and creates a runtime with a mount of it, as `fragments/system.files/tests/app.ts` does (`registerFilesBackend("unwatched", …)`, then `mounts: [{ name: "bucket", files: { backend: "unwatched", root } }]`): a file written through `system.files/write` is read back, listed, and found again after `h.sleep()`. Done when it fails with `No files backend "<backend>" on this host`.

3. **Register it** in `src/backend.ts`, exported as the package's `./backend` (in `package.json` `exports` and `tsdown.config.ts`):

   ```ts
   import { registerFilesBackend } from "@statewalker/core.app-runtime";
   registerFilesBackend("<backend>", async (spec, { storage }) => newFilesApi(spec));
   ```

   It returns a `FilesApi` (`@statewalker/webrun-files`); `storage` is the files fragment's own SQLite. A backend that can see outside changes registers a watcher too (`registerFilesWatcher`). It runs in every host's Worker: only APIs workerd and a browser's Worker have. A bare import registers it, so `package.json` lists the module in `sideEffects` (`["./src/backend.ts", "./dist/backend.js"]`, as `system.s3` has it, in place of hello's `false`), or a bundle drops it. Done when step 2's test passes.

4. **Enable it in an application**, as `apps/files` does (`tests/backends.test.ts` there checks each): its `src/hosts/backends.ts` imports `@statewalker/<fragment>/backend`; each `src/hosts/entry-*.ts` imports `./backends.ts` (the Worker hosts); `scripts/build.ts` gives its `HostApp` `backends: () => import("../src/hosts/backends.ts")` (the hosts in this process, `node` and `serve node`, never load an entry); and `tests/scenario.test.ts`, like every in-process test with such a mount, imports `../src/hosts/backends.ts`. Done when the application's hosts run a scenario step on such a mount (`run-on-hosts`).
