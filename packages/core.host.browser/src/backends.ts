// PROTOTYPE: what a browser host adds (CellB in a Dedicated Worker; the Worker's code runs in that
// worker's realm, so it can reach OPFS and IndexedDB):
//   { backend: "opfs",  root: "notes" }   a directory under the origin's OPFS root
//   { backend: "local", handle: "docs" }  a folder the user picked on the page; the page keeps its
//                                         FileSystemDirectoryHandle in IndexedDB under this key
// A worker cannot ask for permission (no user gesture): the page asks when the user picks the
// folder, and the grant holds for the origin until the page closes. After a reload the backend
// fails with "Permission ... not granted" until the user re-picks or re-grants (core.shell.browser src/shell/page.tsx).
// Both are watched where the browser has a `FileSystemObserver` (statewalker-root#857): changes
// made outside the runtime (another tab, the user's own editor on a picked folder) are reported
// in batches; where it has none, the caller scans.

import {
  type FilesWatcher,
  registerFilesBackend,
  registerFilesWatcher,
} from "@statewalker/core.sdk/files";
import { BrowserFilesApi } from "@statewalker/webrun-files-browser";
import { folderHandles } from "./folder-handles.js";
import { opfsRoot } from "./opfs.js";

type Permissioned = FileSystemDirectoryHandle & {
  queryPermission?(o: { mode: string }): Promise<PermissionState>;
};

type FilesSpec = Parameters<FilesWatcher>[0];

/** The directory a spec names: an OPFS one, or a picked folder (its permission granted). */
async function rootOf(spec: FilesSpec): Promise<FileSystemDirectoryHandle> {
  if (spec.backend === "opfs") {
    const opfs = await opfsRoot();
    return opfs.getDirectoryHandle(`pm-${spec.root}`, { create: true });
  }
  const { handle } = spec;
  if (!handle) throw new Error('The "local" backend needs a folder handle key');
  const rootHandle = (await folderHandles.get(handle)) as Permissioned | undefined;
  if (!rootHandle) throw new Error(`No folder handle "${handle}" in this origin`);
  const state = (await rootHandle.queryPermission?.({ mode: "readwrite" })) ?? "granted";
  if (state !== "granted")
    throw new Error(`Permission for folder "${handle}" not granted (${state}): pick it again`);
  return rootHandle;
}

registerFilesBackend(
  "opfs",
  async (spec) => new BrowserFilesApi({ rootHandle: await rootOf(spec) }),
);
registerFilesBackend(
  "local",
  async (spec) => new BrowserFilesApi({ rootHandle: await rootOf(spec) }),
);

/** A FileSystemObserver's record, as far as the watcher reads it. */
interface ChangeRecord {
  type: string;
  relativePathComponents: string[];
  relativePathMovedFrom?: string[];
}
interface Observer {
  observe(handle: FileSystemHandle, options: { recursive: boolean }): Promise<void>;
  disconnect(): void;
}
type ObserverClass = new (callback: (records: ChangeRecord[]) => void) => Observer;

const pathOf = (parts: string[]) => `/${parts.join("/")}`;

const observe = async (
  spec: FilesSpec,
  onChange: (paths: string[]) => void,
): Promise<(() => void) | undefined> => {
  const Observer = (globalThis as { FileSystemObserver?: ObserverClass }).FileSystemObserver;
  if (!Observer) return undefined;
  const observer = new Observer((records) => {
    const paths = new Set<string>();
    for (const r of records) {
      // the observer lost track ("unknown") or stopped ("errored"): everything may have changed
      if (r.type === "unknown" || r.type === "errored") paths.add("/");
      else paths.add(pathOf(r.relativePathComponents));
      if (r.relativePathMovedFrom) paths.add(pathOf(r.relativePathMovedFrom));
    }
    if (paths.size) onChange([...paths]);
  });
  await observer.observe(await rootOf(spec), { recursive: true });
  return () => observer.disconnect();
};

registerFilesWatcher("opfs", (spec, _files, onChange) => observe(spec, onChange));
registerFilesWatcher("local", (spec, _files, onChange) => observe(spec, onChange));
