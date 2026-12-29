// The comparison of folders over the workspace: its folders by their URIs, read as the caller, whom
// a hidden file is never told of.

import { Access, type CommandScope, fail, type Workspace } from "@statewalker/core.sdk";
import { ProjectFiles } from "@statewalker/system.files/api";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { type ComparedFile, CompareFolders, type Folders } from "./api.js";
import { OverlayFiles, type Row, TooMany } from "./overlay.js";

/** How long one answer reads files (ms), and how many together. */
const BUDGET = 2500;
const TOGETHER = 8;
/** What is remembered of the files compared: this many pairs. */
const MAX_KNOWN = 50_000;
/** A file changed this lately may change again within the same time (ms): not remembered. */
const FRESH = 3000;

/** A folder's own FilesApi, as whoever asks may read it; undefined when there is no such folder for
 * them. */
export async function folderOf(
  { workspace, caller }: Pick<CommandScope, "workspace" | "caller">,
  uri: string,
): Promise<FilesApi | undefined> {
  const at = uri.replace(/\/+$/, "");
  let resource: ReturnType<Workspace["resource"]>;
  try {
    resource = workspace.resource(at);
  } catch {
    return undefined;
  }
  if (caller && workspace.require(Access).of({ caller })(at) === "hidden") return undefined;
  const project = resource.mount.require(ProjectFiles);
  const files = caller ? project.as(caller) : project.files;
  const path = resource.path.replace(/^\/+|\/+$/g, "");
  if (!path) return files;
  if ((await files.stats(`/${path}`))?.kind !== "directory") return undefined;
  return new CompositeFilesApi(files, `/${path}`);
}

/** Pairs of files whose bytes were compared, by their addresses, sizes and times. */
const known = new WeakMap<Workspace, Map<string, boolean>>();

/** The overlay of `folders` as the caller may read them. */
async function overlayOf(scope: CommandScope, folders: Folders): Promise<OverlayFiles> {
  const uris = { ...folders, base: folders.base ?? folders.right };
  const open = async (uri: string) =>
    (await folderOf(scope, uri)) ?? fail(CompareFolders, "not-a-folder", { uri });
  const left = await open(uris.left);
  const right = await open(uris.right);
  const base = uris.base === uris.right ? right : await open(uris.base);
  const { workspace } = scope;
  const pairs = known.get(workspace) ?? new Map<string, boolean>();
  known.set(workspace, pairs);
  return new OverlayFiles({
    left,
    base,
    right,
    async same(row, one, other, compare) {
      const stamps = [one, other].map((p) => row[p]);
      const key = JSON.stringify([
        row.path,
        ...[one, other].flatMap((p) => [uris[p], row[p]?.size, row[p]?.lastModified]),
      ]);
      const before = pairs.get(key);
      if (before !== undefined) return before;
      const is = await compare();
      if (stamps.every((s) => s && Date.now() - s.lastModified > FRESH)) {
        if (pairs.size >= MAX_KNOWN) pairs.clear();
        pairs.set(key, is);
      }
      return is;
    },
  });
}

/** `CompareFolders`: every file at a glance, then the bytes of the others while there is time. */
export async function compareFolders(
  scope: CommandScope,
  { paths, all, ...folders }: Folders & { paths?: readonly string[]; all?: boolean },
) {
  const overlay = await overlayOf(scope, folders);
  const rows = paths
    ? await Promise.all([...new Set(paths)].map((path) => overlay.row(path)))
    : await overlay.rows().catch((e) => {
        if (e instanceof TooMany) return fail(CompareFolders, "too-many", { most: e.most });
        throw e;
      });
  const files: ComparedFile[] = rows.map((row) => overlay.glance(row) ?? { path: row.path });
  const waiting = files.flatMap(({ state }, i) => (state ? [] : [i]));
  const end = Date.now() + BUDGET;
  const work = async () => {
    // (each takes one at least, so that asking again always comes to an end)
    do {
      const i = waiting.shift();
      if (i === undefined) return;
      const row = rows[i] as Row;
      files[i] = await overlay
        .compare(row)
        .catch((e: Error) => ({ path: row.path, error: e.message || String(e) }));
    } while (Date.now() < end);
  };
  await Promise.all(Array.from({ length: TOGETHER }, work));
  const same = files.filter(({ state }) => state === "same").length;
  return {
    files: all ? files : files.filter(({ state }) => state !== "same"),
    same,
    ignored: overlay.ignored,
  };
}
