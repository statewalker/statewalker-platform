// PROTOTYPE: what a browser host adds (CellB in a Dedicated Worker; the Worker's code runs in that
// worker's realm, so it can reach OPFS and IndexedDB):
//   { backend: "opfs",  root: "notes" }   a directory under the origin's OPFS root
//   { backend: "local", handle: "docs" }  a folder the user picked on the page; the page keeps its
//                                         FileSystemDirectoryHandle in IndexedDB under this key
// A worker cannot ask for permission (no user gesture): the page asks when the user picks the
// folder, and the grant holds for the origin until the page closes. After a reload the backend
// fails with "Permission ... not granted" until the user re-picks or re-grants (core.workbench.view-shadcn src/page.tsx).

import { registerFilesBackend } from "@statewalker/core.runtime-storage";
import { BrowserFilesApi } from "@statewalker/webrun-files-browser";
import { folderHandles } from "./folder-handles.js";

registerFilesBackend("opfs", async ({ root }) => {
  const opfs = await navigator.storage.getDirectory();
  return new BrowserFilesApi({
    rootHandle: await opfs.getDirectoryHandle(`pm-${root}`, { create: true }),
  });
});

type Permissioned = FileSystemDirectoryHandle & {
  queryPermission?(o: { mode: string }): Promise<PermissionState>;
};

registerFilesBackend("local", async ({ handle }) => {
  if (!handle) throw new Error('The "local" backend needs a folder handle key');
  const rootHandle = (await folderHandles.get(handle)) as Permissioned | undefined;
  if (!rootHandle) throw new Error(`No folder handle "${handle}" in this origin`);
  const state = (await rootHandle.queryPermission?.({ mode: "readwrite" })) ?? "granted";
  if (state !== "granted")
    throw new Error(`Permission for folder "${handle}" not granted (${state}): pick it again`);
  return new BrowserFilesApi({ rootHandle });
});
