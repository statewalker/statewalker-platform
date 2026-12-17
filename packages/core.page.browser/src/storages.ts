// PROTOTYPE: the storages this page holds, served to its app runtime wherever that runs (a server,
// workerd, CellB in this tab): core.app-runtime/page carries the calls.
//
//   { backend: "page-opfs",  root }    a directory of this browser's private storage (OPFS),
//                                      pm-page-<root>
//   { backend: "page-local", handle }  a folder the person picked; its FileSystemDirectoryHandle
//                                      is kept in this browser's IndexedDB under `handle`, a
//                                      UUID (core.host.browser's folderHandles); the mount, with
//                                      that UUID, is in the user's profile (every runtime of theirs)
//
// A picked folder needs the person's permission again after a reload: `grantFolder` asks for it
// (in a click, the user gesture the browser asks for).

import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { folderHandles } from "@statewalker/core.host.browser";
import type { FilesSpec } from "@statewalker/core.kernel";
import type { FilesApi } from "@statewalker/webrun-files";
import { BrowserFilesApi } from "@statewalker/webrun-files-browser";
import { connect } from "./platform.js";
import { pageVault } from "./vault.js";

type Permissioned = FileSystemDirectoryHandle & {
  queryPermission?(o: { mode: string }): Promise<PermissionState>;
};

async function open(spec: FilesSpec): Promise<FilesApi> {
  if (spec.backend === "page-opfs") {
    const opfs = await navigator.storage.getDirectory();
    const name = `pm-page-${spec.root ?? "files"}`;
    return new BrowserFilesApi({
      rootHandle: await opfs.getDirectoryHandle(name, { create: true }),
    });
  }
  if (spec.backend === "page-local") {
    const handle = spec.handle ?? "";
    const rootHandle = (await folderHandles.get(handle)) as Permissioned | undefined;
    if (!rootHandle) throw new Error(`This browser has no folder "${handle}": mount it here again`);
    const state = (await rootHandle.queryPermission?.({ mode: "readwrite" })) ?? "granted";
    if (state !== "granted")
      throw new Error(
        `Folder "${handle}" needs your permission again: File > Grant Folder Access Again`,
      );
    return new BrowserFilesApi({ rootHandle });
  }
  throw new Error(`This page holds no "${spec.backend}" storage`);
}

/** Whether this browser can keep each kind. */
export const pageStorages = {
  opfs: typeof navigator !== "undefined" && !!navigator.storage?.getDirectory,
  local: typeof window !== "undefined" && "showDirectoryPicker" in window,
};

/** Serves this page's storages and its vault to runtime `name`, connecting again when the socket
 * closes. */
export async function servePageStorages(name: string): Promise<void> {
  const attach = async () => {
    const port = await connect(name, () => setTimeout(() => void attach(), 1000), "storage");
    servePageFiles(port as Parameters<typeof servePageFiles>[0], open, pageVault);
  };
  await attach();
}

/** Asks for access to the picked folder `handle` again (in a click: a user gesture). "missing":
 * this browser does not hold it (it was picked in another one). */
export async function grantFolder(handle: string): Promise<"granted" | "denied" | "missing"> {
  const folder = (await folderHandles.get(handle)) as
    | (FileSystemDirectoryHandle & { requestPermission(o: { mode: string }): Promise<string> })
    | undefined;
  if (!folder) return "missing";
  return (await folder.requestPermission({ mode: "readwrite" })) === "granted"
    ? "granted"
    : "denied";
}
