// PROTOTYPE: the storages this page holds, served to its app runtime wherever that runs (a server,
// workerd, CellB in this tab): core.host/page carries the calls.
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

import { servePageFiles } from "@statewalker/core.host/page";
import { DirectoryFiles, folderHandles } from "@statewalker/core.host.browser";
import { type FilesSpec, StorageError } from "@statewalker/core.sdk";
import type { FilesApi } from "@statewalker/webrun-files";
import { pageVault } from "../vault/index.js";
import { pageLink } from "./link.js";
import { call, connect } from "./platform.js";

type Permissioned = FileSystemDirectoryHandle & {
  queryPermission?(o: { mode: string }): Promise<PermissionState>;
};

async function open(spec: FilesSpec): Promise<FilesApi> {
  if (spec.backend === "page-opfs") {
    const opfs = await navigator.storage.getDirectory();
    const name = `pm-page-${spec.root ?? "files"}`;
    return new DirectoryFiles({
      rootHandle: await opfs.getDirectoryHandle(name, { create: true }),
    });
  }
  if (spec.backend === "page-local") {
    const handle = spec.handle ?? "";
    const rootHandle = (await folderHandles.get(handle)) as Permissioned | undefined;
    if (!rootHandle)
      throw new StorageError(
        "missing",
        "This browser does not hold this folder: mount it here again",
      );
    const state = (await rootHandle.queryPermission?.({ mode: "readwrite" })) ?? "granted";
    if (state !== "granted")
      throw new StorageError(
        "access",
        "The browser asks for access to this folder again: Reconnect it in the explorer",
      );
    return new DirectoryFiles({ rootHandle });
  }
  throw new Error(`This page holds no "${spec.backend}" storage`);
}

/** Whether this browser can keep each kind. */
export const pageStorages = {
  opfs: typeof navigator !== "undefined" && !!navigator.storage?.getDirectory,
  local: typeof window !== "undefined" && "showDirectoryPicker" in window,
};

/** Whether this page's person administers runtime `name`: only an administrator's browser lends it
 * storages. Asked with the cheapest method an administrator alone may call. */
const administers = (name: string) =>
  call("runtime", name, "invites").then(
    () => true,
    (e: { status?: number }) => {
      if (e.status === 403) return false;
      throw e;
    },
  );

/** Serves this page's storages and its vault to runtime `name`, connecting again when the socket
 * closes. Somebody the runtime is only shared with has none to serve: the page runs without. */
export async function servePageStorages(name: string): Promise<void> {
  await pageLink.keep(async (closed) => {
    if (!(await administers(name))) return;
    const port = await connect(name, closed, "storage");
    servePageFiles(port as Parameters<typeof servePageFiles>[0], open, pageVault);
  });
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
