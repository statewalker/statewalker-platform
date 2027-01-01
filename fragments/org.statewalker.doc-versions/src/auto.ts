// Versions the change stream takes (statewalker/statewalker-root#863): a document that has
// versions gets a new one whenever its file changes (system.files' `ProjectChanges`), as the
// runtime's own work (message "Changed"; its author is the member who changed the file, else
// `auto`), unless the setting
// `org.statewalker.doc-versions/auto` is off. A change that leaves the parts as the newest version
// has them takes none.
//
// A burst of changes is one version: a document is taken `TIMING.debounce` ms after the last
// batch that reported it. The fragment's own writes (a restore, a reconstruct) take none: each is
// noted with its bytes' hash before it is written (`ownWrite`), and a reported file still holding
// exactly those bytes is passed over. Every version saved keeps the setting `keep`.
//
// The stream is followed from the first time the fragment is used in a workspace while its
// runtime is awake (a command or the versions view); a change made while it was not followed is
// what a version list reports as `changed`, and the next save takes it.

import type { Workspace } from "@statewalker/core.sdk";
import { FileContent, ProjectChanges } from "@statewalker/system.files/api";
import { tryReadFile } from "@statewalker/webrun-files";
import { DocumentFormat } from "./api.js";
import { announce, documentOf, keepOf, type VersionStore, withVersions } from "./documents.js";
import { AUTO, authorNamed, CHANGED } from "./halves.js";
import { blobId } from "./parts.js";

/** How long a burst of changes is waited out (ms). */
export const TIMING = { debounce: 500 };

/** The fragment's own writes, per workspace: a document's URI -> the hash of the bytes written. */
const own = new WeakMap<Workspace, Map<string, string>>();

/** Notes that the fragment writes `bytes` to `uri` itself: the change it causes takes no version. */
export async function ownWrite(workspace: Workspace, uri: string, bytes: Uint8Array) {
  const writes = own.get(workspace) ?? new Map<string, string>();
  own.set(workspace, writes);
  writes.set(uri, await blobId(bytes));
}

/** Takes back the mark of a write the fragment announced and then did not make. */
export function ownWriteDropped(workspace: Workspace, uri: string) {
  own.get(workspace)?.delete(uri);
}

const followed = new WeakSet<Workspace>();

/** Follows the workspace's change stream, once. */
export function follow(workspace: Workspace, store: VersionStore) {
  if (followed.has(workspace) || !workspace.registry.has(ProjectChanges.id)) return;
  followed.add(workspace);
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let flushing: Promise<void> = Promise.resolve();
  const flush = async () => {
    const uris = [...pending];
    pending.clear();
    if ((await store.setting("auto")) === false) return;
    const keep = await keepOf(store);
    for (const uri of uris) await take(workspace, store, uri, keep).catch(() => undefined);
  };
  workspace.require(ProjectChanges).subscribe((batch) => {
    // only what some format takes (a cheap, synchronous look) is read further
    for (const uri of batch.uris) if (workspace.resource(uri).get(DocumentFormat)) pending.add(uri);
    if (!pending.size) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      flushing = flushing.then(flush, flush);
    }, TIMING.debounce);
  });
}

/** A version of `uri` as it is now, if it has versions and the change is not the fragment's own. */
async function take(workspace: Workspace, versions: VersionStore, uri: string, keep: number) {
  if (!(await versions.of(uri).exists())) return;
  // the runtime's own work: no caller, every part
  const doc = documentOf({ workspace } as never, uri, "read");
  const { files, path } = doc.resource.require(FileContent);
  const bytes = await tryReadFile(files, path);
  if (!bytes) return;
  const writes = own.get(workspace);
  const mine = writes?.get(uri);
  if (mine) {
    writes?.delete(uri);
    if (mine === (await blobId(bytes))) return;
  }
  const parts = await doc.format.decompose(bytes);
  const writer = workspace.require(ProjectChanges).writer(uri);
  const author = writer ? authorNamed(writer) : AUTO;
  await withVersions(versions, doc, (store) => store.save(parts, CHANGED, author, { keep }));
  announce(doc);
}
