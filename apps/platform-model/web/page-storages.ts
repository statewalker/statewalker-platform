// PROTOTYPE: the storages this page holds, served to its app runtime wherever that runs (a server,
// workerd, CellB in this tab): src/storage/page-files.ts carries the calls.
//
//   { backend: "page-opfs",  root }    a directory of this browser's private storage (OPFS),
//                                      pm-page-<root>
//   { backend: "page-local", handle }  a folder the person picked; its FileSystemDirectoryHandle
//                                      is kept in this browser's IndexedDB under `handle`, a
//                                      UUID (folder-handles.ts); the mount, with that UUID, is
//                                      in the user's profile (every runtime of theirs)
//
// A picked folder needs the person's permission again after a reload: the explorer shows the
// folder's error with a Grant Access button (`GrantButton`, a click is the user gesture the
// browser asks for), and File > Grant Folder Access Again asks for every folder at once.

import { folderHandles } from "@statewalker/core.host.browser";
import type { FilesSpec } from "@statewalker/core.runtime-storage";
import { servePageFiles } from "@statewalker/core.runtime-storage";
import type { FilesApi } from "@statewalker/webrun-files";
import { BrowserFilesApi } from "@statewalker/webrun-files-browser";
import { Mount } from "../fragments/system.files/api.ts";
import { connect, rt, run } from "./platform.ts";
import { pageVault } from "./vault.tsx";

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

type PickerWindow = {
  showDirectoryPicker(o: { mode: string }): Promise<FileSystemDirectoryHandle>;
};

/** A mount's id, from a name: lower case, digits and "-", free in this workspace. */
async function freeMountName(name: string): Promise<string> {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "folder";
  const { projects } = (await rt("describe")) as {
    projects: (string | { name: string; mountPoint?: string })[];
  };
  // free as an id and as a mount point (the default one)
  const taken = new Set(
    projects.flatMap((p) => (typeof p === "string" ? [p] : [p.name, p.mountPoint ?? p.name])),
  );
  let free = base;
  for (let n = 2; taken.has(free); n++) free = `${base}-${n}`;
  return free;
}

/** Mounts a folder the person picks (a user gesture), kept by this page: any host. */
export async function mountLocalFolder(o: { title?: string; mountPoint?: string } = {}) {
  const folder = await (window as unknown as PickerWindow).showDirectoryPicker({
    mode: "readwrite",
  });
  const name = await freeMountName(folder.name);
  const handle = crypto.randomUUID();
  await folderHandles.put(handle, folder);
  await run(Mount, {
    name,
    backend: "page-local",
    handle,
    title: o.title || folder.name,
    ...(o.mountPoint ? { mountPoint: o.mountPoint } : {}),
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

/** Mounts a directory of this browser's private storage (OPFS), kept by this page: any host. */
export async function mountBrowserStorage(
  o: { title?: string; mountPoint?: string; root?: string } = {},
) {
  const name = await freeMountName(o.root || o.mountPoint || "browser");
  await run(Mount, {
    name,
    backend: "page-opfs",
    root: o.root || name,
    title: o.title || "Browser Storage",
    ...(o.mountPoint ? { mountPoint: o.mountPoint } : {}),
  });
}
