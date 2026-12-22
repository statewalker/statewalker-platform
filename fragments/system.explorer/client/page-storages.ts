// PROTOTYPE: mounting a storage this page holds (a picked folder, a directory of OPFS) as a project
// of the workspace, through system.files' Mount; @statewalker/core.shell.browser serves them.

import { folderHandles } from "@statewalker/core.host.browser";
import { rt, run } from "@statewalker/core.shell.browser/connection";
import { Mount } from "@statewalker/system.files/api";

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
  const { mounts } = (await rt("describe")) as {
    mounts: (string | { name: string; mountPoint?: string })[];
  };
  // free as an id and as a mount point (the default one)
  const taken = new Set(
    mounts.flatMap((p) => (typeof p === "string" ? [p] : [p.name, p.mountPoint ?? p.name])),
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
