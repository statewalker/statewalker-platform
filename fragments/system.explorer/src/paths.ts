// Where an explorer's URI is: its project's FilesApi and path, and whether it is a file or a
// folder (the files fragment's `ProjectFiles`). The URI helpers are the platform's (uris.ts).

import type { Resource, Workspace } from "@statewalker/core.sdk";
import { childUri, nameOf } from "@statewalker/system.files/addresses";
import { ProjectFiles } from "@statewalker/system.files/api";
import type { FilesApi } from "@statewalker/webrun-files";

export { parentUri, within } from "@statewalker/core.sdk";
export { childUri, nameOf };

export interface Located {
  uri: string;
  resource: Resource;
  files: FilesApi;
  /** "/" for a project's root, else "/docs/a.md". */
  path: string;
  /** The last segment, or the project's name for its root. */
  name: string;
}

/** A resource URI's project, FilesApi and path. A trailing slash is dropped. */
export function locate(workspace: Workspace, uri: string): Located {
  const resource = workspace.resource(uri.replace(/\/+$/, ""));
  return {
    uri: resource.path ? childUri(resource.mount.root, resource.path) : resource.mount.root,
    resource,
    files: resource.mount.require(ProjectFiles).files,
    path: `/${resource.path}`,
    name: resource.path.split("/").pop() || resource.mount.name,
  };
}

export async function kindOf(l: Located): Promise<"file" | "directory" | undefined> {
  if (l.path === "/") return "directory";
  return (await l.files.stats(l.path))?.kind;
}
