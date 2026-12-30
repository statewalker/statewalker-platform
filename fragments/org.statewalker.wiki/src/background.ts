// The wikis' part of the search index follows their pages while nobody searches: the search's index
// is filled by the build fragment's chain, which works on a project once someone asks for it, and
// follows its changes from then on while the runtime is awake (a long work goes on as the chain's
// own job). So the runtime half asks once, at the first change of each wiki since the runtime woke:
// the first search after a large change is fast.
//
// It asks as the runtime, never as a member: a change batch names no author, and the index is the
// runtime's. Each search filters what it answers per caller (`access.check`).

import {
  type Ctx,
  childUri,
  Projects,
  pathIn,
  plainUri,
  type Workspace,
} from "@statewalker/core.sdk";
import { ProjectChanges, ProjectFiles } from "@statewalker/system.files/api";
import { ID } from "./api.js";
import { refresh, type WikiRef } from "./indexer.js";

const trim = (uri: string) => uri.replace(/\/+$/, "");

/** The wiki `uri` is in (its folder's URI), or undefined: outside every wiki. A top-level entry
 * itself is a wiki when it is a folder, or when it is gone and named as a folder is (no
 * extension): a wiki deleted. */
export async function wikiOf(workspace: Workspace, uri: string): Promise<string | undefined> {
  for (const mount of workspace.storages()) {
    const root = trim(mount.root);
    if (!uri.startsWith(`${root}/`)) continue;
    const rest = pathIn(root, uri) ?? "";
    const top = rest.split("/")[0] ?? "";
    if (!top || top.startsWith(".")) return undefined;
    if (rest.includes("/")) return childUri(root, top);
    const stats = await mount
      .get(ProjectFiles)
      ?.files.stats(`/${top}`)
      .catch(() => undefined);
    if (stats ? stats.kind === "directory" : !/\.[^.]+$/.test(top)) return childUri(root, top);
    return undefined;
  }
  return undefined;
}

const refOf = (uri: string): WikiRef => {
  const id = plainUri(uri.replace(/^resource:\/\//, ""));
  return { id, uri, title: id.split("/").pop() ?? id };
};

export function start(scope: Ctx): (() => void) | undefined {
  const { workspace } = scope;
  if (!workspace.registry.has(ProjectChanges.id)) return undefined;
  /** The wikis whose changes the chain follows, with the projects as they were. */
  const followed = new Set<string>();
  let known = "";
  const projects = async () =>
    workspace.registry.has(Projects.id)
      ? (await workspace.require(Projects).list())
          .map((p) => p.uri)
          .sort()
          .join("\n")
      : "";
  return workspace.require(ProjectChanges).subscribe(({ uris }) => {
    void (async () => {
      // a project made, moved or renamed in a wiki has an index of its own, which nobody asked for
      const now = await projects();
      if (now !== known) followed.clear();
      known = now;
      for (const uri of uris) {
        const wiki = await wikiOf(workspace, uri);
        if (!wiki || followed.has(wiki)) continue;
        followed.add(wiki);
        try {
          await refresh(scope, refOf(wiki));
        } catch (e) {
          // the next change asks again
          followed.delete(wiki);
          console.error(`${ID}: ${refOf(wiki).id} was not indexed:`, e);
        }
      }
    })().catch((e) => console.error(`${ID}: a change was not heard:`, e));
  });
}
