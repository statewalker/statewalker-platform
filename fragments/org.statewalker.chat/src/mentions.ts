// The files a message can name (`@` in the composer): those the member's agent may read, by a
// part of their name. What goes into the message is the path the agent's own file tools take
// ("/notes/Clients/offer.docx"), so it needs no explaining to the agent and nothing is attached.

import type { FilesApi } from "@statewalker/webrun-files";
import { plain } from "./find.js";

/** At most this many entries of each project are looked at: enough for a person's folder, and
 * quick on a large one. */
const MAX_ENTRIES = 5000;
/** How many a list shows. */
export const MAX_FOUND = 8;

export interface NamedFile {
  path: string;
  folder?: true;
}

const nameOf = (path: string) => path.split("/").at(-1) ?? path;
const depthOf = (path: string) => path.split("/").length;

/** `files` whose name holds `query`: names starting with it first, then the nearest the top. */
export function matching(files: readonly NamedFile[], query: string): NamedFile[] {
  const wanted = plain(query).text;
  return files
    .map((file) => ({ file, at: plain(nameOf(file.path)).text.indexOf(wanted) }))
    .filter(({ at }) => at >= 0)
    .sort(
      (a, b) =>
        Number(a.at > 0) - Number(b.at > 0) ||
        depthOf(a.file.path) - depthOf(b.file.path) ||
        a.file.path.localeCompare(b.file.path),
    )
    .slice(0, MAX_FOUND)
    .map(({ file }) => file);
}

/** A project's files and folders, as paths under `/<name>`; dot files and folders left out. */
export async function entriesOf(name: string, files: FilesApi): Promise<NamedFile[]> {
  const found = new Map<string, NamedFile>([[`/${name}`, { path: `/${name}`, folder: true }]]);
  let seen = 0;
  for await (const e of files.list("/", { recursive: true })) {
    const parts = e.path.split("/").filter(Boolean);
    if (parts.some((p) => p.startsWith("."))) continue;
    // counted once kept: a large `.git`, listed first, must not hide the files
    if (++seen > MAX_ENTRIES) break;
    // a storage of files alone lists no folders
    for (let n = 1; n < parts.length; n++) {
      const path = `/${name}/${parts.slice(0, n).join("/")}`;
      found.set(path, { path, folder: true });
    }
    const path = `/${name}/${parts.join("/")}`;
    found.set(path, e.kind === "directory" ? { path, folder: true } : { path });
  }
  return [...found.values()];
}

/** The `@` being typed at `caret`: where it starts and what follows it. One inside a word (an
 * address) is none. */
export function mentionAt(
  text: string,
  caret: number,
): { start: number; query: string } | undefined {
  const m = /(?:^|[\s("'«])@([^\s@]*)$/.exec(text.slice(0, caret));
  return m ? { start: caret - (m[1] ?? "").length - 1, query: m[1] ?? "" } : undefined;
}

/** `file` as the message says it: a folder ends with a slash, a path with a space is quoted. */
export const written = ({ path, folder }: NamedFile): string => {
  const said = folder ? `${path}/` : path;
  return /\s/.test(said) ? `"${said}"` : said;
};
