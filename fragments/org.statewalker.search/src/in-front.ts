// The folder each member's open file is in, which the Search view offers to search alone: the
// project that holds the file, where there is one, else the folder the file is in.

import { parentUri, Views, type Workspace } from "@statewalker/core.sdk";
import { Workbench } from "@statewalker/system.workbench/api";
import { searchView } from "./api.js";

interface Front {
  view: string;
  uri: string;
}
const fronts = new WeakMap<Workspace, Map<string, Front>>();

/** The folder of the file `user` last had in front, while it is open. */
export async function folderInFront(
  workspace: Workspace,
  user: string,
): Promise<string | undefined> {
  const front = fronts.get(workspace)?.get(user);
  if (!front || !(await workspace.require(Views).get(front.view))) return undefined;
  const project = workspace.require(Workbench).projectOf(user);
  return project && front.uri.startsWith(`${project}/`) ? project : parentUri(front.uri);
}

/** Hears what each member's pages bring to the front; their Search view follows. Returns what stops
 * it. */
export function followFront(workspace: Workspace): (() => void) | undefined {
  if (!workspace.registry.has(Workbench.id)) return undefined;
  const all = new Map<string, Front>();
  fronts.set(workspace, all);
  const views = workspace.require(Views);
  const heard = async (view: string, user: string) => {
    const uri = (await views.get(view))?.params?.uri;
    if (typeof uri === "string" && uri) all.set(user, { view, uri });
    const search = searchView(user);
    if (await views.get(search)) await views.reload(search);
  };
  return workspace
    .require(Workbench)
    .onActive((view, user = "") => void heard(view, user).catch(() => undefined));
}
