// The files of a project as folders, each with the fingerprint of all it holds: a folder's summary
// belongs to exactly these files. Pure functions.

import { hashOf } from "@statewalker/fragment.sites/checked";

/** A file with text: its path, and the fingerprint of its text. */
export interface TextFile {
  path: string;
  hash: string;
  /** How many pieces its text has. */
  pieces: number;
}

export interface Folder {
  /** Its path; "" for the top one. */
  path: string;
  name: string;
  files: TextFile[];
  folders: Folder[];
  /** How many files it holds, those of its folders too. */
  count: number;
  /** The key of its summary; none when it holds too little for one. */
  key?: string;
  /** Of what it holds. */
  hash: string;
}

/** The fewest files, and things directly in it, that a folder has a summary for: of less, its
 * files' own summaries say as much. */
const MIN_FILES = 3;
const MIN_ENTRIES = 2;

export const fileKey = (hash: string) => `file/${hash}`;
export const nameIn = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export function treeOf(files: readonly TextFile[]): Folder {
  const empty = (path: string): Folder => ({
    path,
    name: nameIn(path),
    files: [],
    folders: [],
    count: 0,
    hash: "",
  });
  const all = new Map<string, Folder>([["", empty("")]]);
  const folderAt = (path: string): Folder => {
    const known = all.get(path);
    if (known) return known;
    const made = empty(path);
    all.set(path, made);
    folderAt(path.slice(0, Math.max(0, path.lastIndexOf("/")))).folders.push(made);
    return made;
  };
  for (const file of [...files].sort((a, b) => (a.path < b.path ? -1 : 1)))
    folderAt(file.path.slice(0, Math.max(0, file.path.lastIndexOf("/")))).files.push(file);
  const close = (folder: Folder): Folder => {
    for (const inner of folder.folders) close(inner);
    folder.count = folder.folders.reduce((n, f) => n + f.count, folder.files.length);
    folder.hash = hashOf(
      JSON.stringify([
        folder.files.map((f) => [nameIn(f.path), f.hash]),
        folder.folders.map((f) => [f.name, f.hash]),
      ]),
    );
    if (folder.count >= MIN_FILES && folder.files.length + folder.folders.length >= MIN_ENTRIES)
      folder.key = `folder/${folder.hash}`;
    return folder;
  };
  return close(all.get("") as Folder);
}

/** The folders that have a summary, the inner ones before those that hold them. */
export function foldersOf(folder: Folder): Folder[] {
  return [...folder.folders.flatMap(foldersOf), ...(folder.key ? [folder] : [])];
}

/** The folder at `path`, if it holds a file with text. */
export function folderIn(folder: Folder, path: string): Folder | undefined {
  if (path === folder.path) return folder;
  const inner = folder.folders.find((f) => path === f.path || path.startsWith(`${f.path}/`));
  return inner && folderIn(inner, path);
}

/** What a folder's summary is made from: its files, and its folders, one without a summary of its
 * own by what it holds. Their paths are those in it: two folders that hold the same have one
 * summary, and who sees one of them is not told where the other is. */
export function partsOf(folder: Folder): { path: string; key: string }[] {
  return [
    ...folder.folders.flatMap((f) =>
      f.key
        ? [{ path: `${f.name}/`, key: f.key }]
        : partsOf(f).map(({ path, key }) => ({ path: `${f.name}/${path}`, key })),
    ),
    ...folder.files.map((f) => ({ path: nameIn(f.path), key: fileKey(f.hash) })),
  ];
}

/** The key of a collection's summary: these documents, as they are. None for less than two. It says
 * that the summary has first questions too: one kept before it had them is made again. */
export const collectionKey = (
  documents: readonly { path: string; hash: string }[],
): string | undefined =>
  documents.length < 2
    ? undefined
    : `collection-questions/${hashOf(
        JSON.stringify(
          documents.map((d) => [d.path, d.hash]).sort(([a = ""], [b = ""]) => (a < b ? -1 : 1)),
        ),
      )}`;
