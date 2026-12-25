// Names and addresses. Inside the fragment a project and its files go by their names, as the files
// API lists them; a caller gives and gets addresses (URIs), and access is asked by them. What an
// address reads otherwise (`#`, `?`, `%`) is escaped in one and not in the other.

import type { Workspace } from "@statewalker/core.sdk";

/** The address of a project, a folder or a file named as it is. */
export const addressOf = (name: string) => name.replace(/[%#?]/g, encodeURIComponent);

/** What the address `uri` names; undefined when that is no file or folder of the workspace. */
export function nameOf(ws: Workspace, uri: string): string | undefined {
  try {
    const { mount, path } = ws.resource(uri);
    const root = mount.root.replace(/\/+$/, "");
    return path ? `${root}/${path}` : root;
  } catch {
    return undefined;
  }
}
