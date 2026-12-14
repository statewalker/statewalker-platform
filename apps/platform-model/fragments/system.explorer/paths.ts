// Where an explorer's URI is: its project's FilesApi and path, and whether it is a file or a
// folder (the files fragment's `ProjectFiles`). The URI helpers are the platform's (uris.ts).

import type { FilesApi } from "@statewalker/webrun-files";
import type { Resource, Workspace } from "../../src/model/workspace.ts";
import { ProjectFiles } from "../system.files/api.ts";

export { childUri, nameOf, parentUri, within } from "../../src/model/uris.ts";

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
    uri: resource.path ? resource.uri : resource.project.root,
    resource,
    files: resource.project.require(ProjectFiles).files,
    path: `/${resource.path}`,
    name: resource.path.split("/").pop() || resource.project.name,
  };
}

export async function kindOf(l: Located): Promise<"file" | "directory" | undefined> {
  if (l.path === "/") return "directory";
  return (await l.files.stats(l.path))?.kind;
}
