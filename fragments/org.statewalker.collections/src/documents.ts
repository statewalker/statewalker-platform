// The documents of a collection, as who asks may read them, and what the search has of each.

import { type Ctx, childUri, parentUri, plainUri, within } from "@statewalker/core.sdk";
import { chosen, mayHold } from "@statewalker/core.sdk/access";
import {
  type IndexStatus,
  Status,
  Unread,
  type UnreadFiles,
} from "@statewalker/fragment.search/api";
import { ProjectFiles, StatFile } from "@statewalker/system.files/api";
import { projectPaths } from "@statewalker/system.files/project-paths";
import { type CollectionDocument, type FindsNothing, MAX_DOCUMENTS } from "./api.js";

interface Found extends CollectionDocument {
  modified: number;
}

/** Folders listed at once: many small answers, one storage. */
const AT_ONCE = 8;
/** Folders asked about one by one; with more, their projects are. */
const MAX_FOLDERS = 50;

/** The files that `files` choose, in the folders that may hold some; what the search never looks at
 * (dot files, dot folders, `node_modules`) is left out. */
export async function documentsOf(
  ctx: Ctx,
  files: readonly string[],
): Promise<{ found: Found[]; partial: boolean }> {
  const found: Found[] = [];
  for (const mount of ctx.workspace.storages()) {
    const at = mount.mountPoint;
    const own = mayHold(files, at) || chosen(files, at) ? mount.get(ProjectFiles) : undefined;
    if (!own) continue;
    const storage = ctx.caller ? own.as(ctx.caller) : own.files;
    let folders = ["/"];
    try {
      while (folders.length) {
        const inner: string[] = [];
        for (let i = 0; i < folders.length; i += AT_ONCE) {
          const lists = await Promise.all(
            folders.slice(i, i + AT_ONCE).map(async (folder) => {
              const entries = [];
              for await (const e of storage.list(folder))
                if (!e.name.startsWith(".") && e.name !== "node_modules") entries.push(e);
              return entries;
            }),
          );
          for (const e of lists.flat()) {
            const path = `${at}${e.path}`;
            if (e.kind === "directory") {
              if (mayHold(files, path) || chosen(files, path)) inner.push(e.path);
            } else if (chosen(files, path)) {
              if (found.length === MAX_DOCUMENTS) return { found: sorted(found), partial: true };
              const uri = childUri(mount.root, e.path.slice(1));
              found.push({ uri, path, size: e.size, modified: e.lastModified });
            }
          }
        }
        folders = inner;
      }
    } catch (e) {
      // a storage out of reach (another browser's folder) hides no other project's documents
      console.warn(`${mount.root}: its documents are not listed`, e);
    }
  }
  return { found: sorted(found), partial: false };
}

const sorted = (found: Found[]) => found.sort((a, b) => a.path.localeCompare(b.path));

/** The paths and masks of `files` that choose none of the documents `found`, each with a file of the
 * same name elsewhere, which may be what was meant. An empty folder is no mistake. */
export async function findsNothing(
  ctx: Ctx,
  files: readonly string[],
  found: readonly { path: string }[],
): Promise<FindsNothing[]> {
  const idle = files.filter(
    (file) => !file.startsWith("!") && !found.some(({ path }) => chosen([file], path)),
  );
  const lost = [];
  for (const file of idle) if (!(await isFolder(ctx, file))) lost.push(file);
  if (!lost.length) return [];
  const projects = await projectPaths(ctx);
  const byName = new Map<string, string>();
  for (const { uri, paths } of projects)
    for (const path of paths) {
      const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
      if (!byName.has(name))
        byName.set(name, `${plainUri(uri.slice("resource://".length))}/${path}`);
    }
  return lost.map((file) => {
    const instead = byName.get(file.slice(file.lastIndexOf("/") + 1).toLowerCase());
    return { file, ...(instead && { instead }) };
  });
}

async function isFolder(ctx: Ctx, file: string): Promise<boolean> {
  if (/[*?]/.test(file)) return false;
  const [root = "", ...rest] = file.split("/").filter(Boolean);
  try {
    const at = await ctx.runtime.run(StatFile, {
      uri: childUri(`resource://${root}`, rest.join("/")),
    });
    return at.exists && at.kind === "directory";
  } catch {
    return false; // no such project
  }
}

const extensionOf = (uri: string) => /\.([^./]+)$/.exec(uri)?.[1]?.toLowerCase() ?? "";

/** What the search has of a document, told by its project's index and by what that left out. */
function stateIn(
  { uri, modified }: Found,
  index: IndexStatus,
  left: UnreadFiles | undefined,
): Pick<CollectionDocument, "state" | "reason"> {
  const path = plainUri(uri).slice(index.project.length + 1);
  const { on, extensions, exclude = [], indexed, working } = index;
  if (
    !on ||
    (extensions && !extensions.includes(extensionOf(uri))) ||
    exclude.some((folder) => within(path, folder))
  )
    return { state: "off" };
  const why = left?.files.find((f) => f.path === path)?.reason;
  if (why === "recognizing") return { state: "reading" };
  if (!indexed || modified > indexed) return { state: working ? "reading" : "waiting" };
  if (why) return { state: "unread", reason: why };
  // not all that was left out is listed: it may be among those that are not
  return left && left.total <= left.files.length && !left.partial ? { state: "read" } : {};
}

/** The documents, each with its state where the application has the search. */
export async function withStates(ctx: Ctx, found: Found[]): Promise<CollectionDocument[]> {
  const bare = ({ modified: _, ...document }: Found): CollectionDocument => document;
  const { registry } = ctx.workspace;
  if (!found.length || !registry.command(Status.id) || !registry.command(Unread.id))
    return found.map(bare);
  const parents = [...new Set(found.map((d) => parentUri(d.uri)))];
  const folders =
    parents.length <= MAX_FOLDERS
      ? parents
      : [...new Set(found.map((d) => ctx.workspace.resource(d.uri).mount.root))];
  try {
    const [status, unread] = await Promise.all([
      ctx.runtime.run(Status, { folders }),
      ctx.runtime.run(Unread, { folders }),
    ]);
    return found.map((document) => {
      const at = plainUri(document.uri);
      // of the folders asked about, the nearest; of a project in another, the inner one
      const nearest = <T extends { project: string; folder?: string }>(all: readonly T[]) =>
        all
          .filter((i) => within(at, i.project) && within(document.uri, i.folder ?? ""))
          .sort(
            (a, b) =>
              b.project.length - a.project.length ||
              (b.folder?.length ?? 0) - (a.folder?.length ?? 0),
          )[0];
      const index = nearest(status.indexes);
      return {
        ...bare(document),
        ...(index ? stateIn(document, index, nearest(unread.indexes)) : {}),
      };
    });
  } catch (e) {
    console.warn("What the search has of a collection's documents is not known", e);
    return found.map(bare);
  }
}
