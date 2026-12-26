// The wikis (wiki.core's scan, without its LLM stages): each top-level folder of a project is a
// wiki. Its index is the search fragment's (statewalker/statewalker-root#862): one index per
// project, fed by the change stream, filtered per caller; a wiki is searched, counted and indexed
// again as the files under its folder.

import { type CommandScope, fail, type Workspace } from "@statewalker/core.sdk";
import { Reindex, Status } from "@statewalker/fragment.search/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { type IndexReport, SearchWiki } from "./api.js";
import { WIKI_EXTENSIONS } from "./index-core.js";

export interface WikiRef {
  /** `<project>/<folder>`. */
  id: string;
  /** Its folder's address: `resource://<project>/<folder>`. */
  uri: string;
  title: string;
}

const isDot = (name: string) => name.startsWith(".");

/** The wikis: every top-level folder of every project, but dot folders. */
export async function wikisOf(workspace: Workspace): Promise<WikiRef[]> {
  const found: WikiRef[] = [];
  for (const project of workspace.mounts()) {
    const files = project.get(ProjectFiles)?.files;
    if (!files) continue;
    const root = project.root.replace(/\/+$/, "");
    for await (const e of files.list("/"))
      if (e.kind === "directory" && !isDot(e.name))
        found.push({
          id: `${root.replace(/^resource:\/\//, "")}/${e.name}`,
          // an address reads these otherwise
          uri: `${root}/${e.name.replace(/[%#?]/g, encodeURIComponent)}`,
          title: e.name,
        });
  }
  return found.sort((a, b) => a.id.localeCompare(b.id));
}

/** The wikis `wiki` names (all when absent); an unknown one is refused. */
export async function pick(workspace: Workspace, wiki?: string): Promise<WikiRef[]> {
  const all = await wikisOf(workspace);
  if (!wiki) return all;
  const id = wiki.replace(/^resource:\/\//, "").replace(/\/$/, "");
  const found = all.filter((w) => w.id === id);
  // each command that names a wiki declares "no-wiki" alike
  if (!found.length) fail(SearchWiki, "no-wiki", { wiki });
  return found;
}

/** Brings a wiki's part of the search index up to date with its files, as the caller. */
export async function refresh(
  scope: CommandScope,
  wiki: WikiRef,
  force = false,
): Promise<IndexReport> {
  const { indexes } = await scope.runtime.run(Reindex, { under: wiki.uri, force });
  const sum = (key: "documents" | "added" | "updated" | "removed") =>
    indexes.reduce((n, r) => n + r[key], 0);
  return {
    id: wiki.id,
    documents: sum("documents"),
    added: sum("added"),
    updated: sum("updated"),
    removed: sum("removed"),
  };
}

/** What the search index holds of each wiki, and how many of its documents could not be read, as
 * the caller sees them. */
export async function statsOf(scope: CommandScope, wikis: readonly WikiRef[]) {
  if (!wikis.length) return [];
  const { indexes } = await scope.runtime.run(Status, {
    folders: wikis.map((w) => w.uri),
    unread: WIKI_EXTENSIONS,
  });
  return wikis.map((wiki) => {
    const its = indexes.filter((i) => i.folder === wiki.uri);
    const sum = (key: "documents" | "blocks" | "unread") =>
      its.reduce((n, i) => n + (i[key] ?? 0), 0);
    const indexed = its[0]?.indexed;
    return {
      ...wiki,
      documents: sum("documents"),
      sections: sum("blocks"),
      unread: sum("unread"),
      ...(indexed ? { indexed } : {}),
    };
  });
}
