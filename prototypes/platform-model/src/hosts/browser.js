// PROTOTYPE: what a browser host adds (CellB in a Dedicated Worker; the Worker's code runs in that
// worker's realm, so it can reach OPFS and IndexedDB):
//   { backend: "opfs",  root: "notes" }   a directory under the origin's OPFS root
//   { backend: "local", handle: "docs" }  a folder the user picked on the page; the page keeps its
//                                         FileSystemDirectoryHandle in IndexedDB under this key
// A worker cannot ask for permission (no user gesture): the page asks when the user picks the
// folder, and the grant holds for the origin until the page closes. After a reload the backend
// fails with "Permission ... not granted" until the user re-picks or re-grants (web/app.js).
import { BrowserFilesApi } from "@statewalker/webrun-files-browser";
import { registerFilesBackend } from "../files-backends.js";
import { handles } from "./handles.js";

registerFilesBackend("opfs", async ({ root }) => {
  const opfs = await navigator.storage.getDirectory();
  return new BrowserFilesApi({
    rootHandle: await opfs.getDirectoryHandle(`pm-${root}`, { create: true }),
  });
});

registerFilesBackend("local", async ({ handle }) => {
  const rootHandle = await handles.get(handle);
  if (!rootHandle) throw new Error(`No folder handle "${handle}" in this origin`);
  const state = (await rootHandle.queryPermission?.({ mode: "readwrite" })) ?? "granted";
  if (state !== "granted")
    throw new Error(`Permission for folder "${handle}" not granted (${state}): pick it again`);
  return new BrowserFilesApi({ rootHandle });
});
