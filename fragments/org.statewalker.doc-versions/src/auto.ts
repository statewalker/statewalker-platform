// Versions the change stream takes (statewalker/statewalker-root#863): a document that has
// versions gets a new one whenever its file changes (system.files' `ProjectChanges`), as the
// runtime's own work (author `auto`, message "Changed"), unless the setting
// `org.statewalker.doc-versions/auto` is off. A change that leaves the parts as the newest version
// has them (a restore's own write, a save) takes none.
//
// The stream is followed from the first time the fragment is used in a workspace while its
// runtime is awake (a command or the versions view); a change made while it was not followed is
// what a version list reports as `changed`, and the next save takes it.

import type { Workspace } from "@statewalker/core.kernel";
import { ProjectChanges } from "@statewalker/system.files/api";
import type { FilesApi } from "@statewalker/webrun-files";
import { DocumentFormat } from "./api.js";
import { currentParts, documentOf, withStore } from "./documents.js";
import type { Link } from "./server.js";
import { AUTO, hasVersions, saveVersion } from "./store.js";

const followed = new WeakMap<Workspace, { flushing?: Promise<void> }>();

/** Follows the workspace's change stream, once. */
export function follow(workspace: Workspace, f: Link, storage: FilesApi) {
  if (followed.has(workspace) || !workspace.registry.has(ProjectChanges.id)) return;
  const state: { flushing?: Promise<void> } = {};
  followed.set(workspace, state);
  const pending = new Set<string>();
  const flush = async () => {
    while (pending.size) {
      const uris = [...pending];
      pending.clear();
      if ((await f.setting(workspace, "auto")) === false) continue;
      for (const uri of uris) await take(workspace, storage, uri).catch(() => undefined);
    }
    state.flushing = undefined;
  };
  workspace.require(ProjectChanges).subscribe((batch) => {
    // only what some format takes (a cheap, synchronous look) is read further
    for (const uri of batch.uris) if (workspace.resource(uri).get(DocumentFormat)) pending.add(uri);
    if (pending.size) state.flushing ??= Promise.resolve().then(flush);
  });
}

/** A version of `uri` as it is now, if it has versions. */
async function take(workspace: Workspace, storage: FilesApi, uri: string) {
  if (!(await hasVersions(storage, uri))) return;
  // the runtime's own work: no caller, every part
  const doc = documentOf({ workspace } as never, uri, "read");
  const parts = await currentParts(doc);
  await withStore(storage, doc, false, (store) =>
    store ? saveVersion(store, parts, "Changed", AUTO) : Promise.resolve(undefined),
  );
}
