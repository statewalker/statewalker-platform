// What a file's tab is called: the file's name. Of two open files with one name each says its folder
// too, then its project; of one file open in two editors, the editor. The whole path is the tab's
// tooltip.

import { shownPath } from "@statewalker/core.sdk";

/** The parts of an editor's id: "editor:resource://notes/docs/a.md#system.files/text-editor". */
function partsOf(surfaceId: string) {
  const m = surfaceId.match(/^editor:resource:\/\/([^/]+)\/([^#]+)(?:#.*\/(.*))?$/);
  if (!m) return undefined;
  const path = shownPath(`resource://${m[2]}`).slice(1);
  const at = path.replace(/\/$/, "").lastIndexOf("/");
  return {
    project: m[1] as string,
    path,
    folder: path.slice(0, Math.max(at, 0)),
    name: path.slice(at + 1),
    editor: m[3],
  };
}

/** The title of the file's tab `surfaceId` among the open ones `open`; undefined for a view that is
 * no file's. `called` is its editor's own name. */
export function fileTitle(
  surfaceId: string,
  open: readonly string[],
  called?: string,
): string | undefined {
  const own = partsOf(surfaceId);
  if (!own) return undefined;
  const alike = [...new Set(open)]
    .filter((id) => id !== surfaceId)
    .flatMap((id) => partsOf(id) ?? [])
    .filter((other) => other.name === own.name);
  const same = alike.filter((other) => other.path === own.path);
  const more = [
    alike.length > same.length && own.folder,
    same.some((other) => other.project !== own.project) && own.project,
    same.some((other) => other.project === own.project) && own.editor && (called ?? own.editor),
  ].filter(Boolean);
  return [own.name, ...more].join(" · ");
}

/** What tells a view of the file `uri` from views of the same title about the files `others`: its
 * folder, its project; empty when nothing has to. */
export function apartFrom(uri: string, others: readonly string[]): string {
  const own = partsOf(`editor:${uri}`);
  const alike = others
    .filter((other) => other !== uri)
    .flatMap((o) => partsOf(`editor:${o}`) ?? []);
  if (!own || !alike.length) return "";
  return [
    alike.some((other) => other.path !== own.path) && own.folder,
    alike.some((other) => other.path === own.path) && own.project,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The file's whole path, with its project unless it is `home`; undefined for a view that is no
 * file's. */
export function filePath(surfaceId: string, home?: string): string | undefined {
  const own = partsOf(surfaceId);
  return own && `${own.path}${own.project !== home ? ` · ${own.project}` : ""}`;
}
