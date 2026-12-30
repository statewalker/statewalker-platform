// The files of a comparison of folders as a tree: which are shown, and what a folder says of those
// in it.

import type { ComparedFile, FILE_STATES } from "../src/api.js";

export type State = (typeof FILE_STATES)[number];
/** What is shown: every file, or those of one state. */
export type Filter = "all" | State;

/** A folder of the tree, with the files under it that are shown. */
export interface FolderNode {
  /** Its path; "" for the top. */
  path: string;
  name: string;
  folders: FolderNode[];
  files: ComparedFile[];
  /** The files under it that are not the same, and those in conflict among them. */
  changed: number;
  conflicts: number;
  /** Whether a side changed something under it. */
  left: boolean;
  right: boolean;
  /** The state every file under it has, when it is one. */
  state?: State;
}

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export function treeOf(files: Iterable<ComparedFile>, filter: Filter): FolderNode {
  const make = (path: string): FolderNode => ({
    path,
    name: nameOf(path),
    folders: [],
    files: [],
    changed: 0,
    conflicts: 0,
    left: false,
    right: false,
  });
  const top = make("");
  const nodes = new Map([["", top]]);
  const folder = (path: string): FolderNode => {
    const known = nodes.get(path);
    if (known) return known;
    const node = make(path);
    nodes.set(path, node);
    folder(path.slice(0, Math.max(0, path.lastIndexOf("/")))).folders.push(node);
    return node;
  };
  for (const file of files) {
    if (filter !== "all" && file.state !== filter) continue;
    folder(file.path.slice(0, Math.max(0, file.path.lastIndexOf("/")))).files.push(file);
  }
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  const sum = (node: FolderNode) => {
    const states = new Set<State | undefined>();
    for (const inner of node.folders) {
      sum(inner);
      node.changed += inner.changed;
      node.conflicts += inner.conflicts;
      node.left ||= inner.left;
      node.right ||= inner.right;
      states.add(inner.state);
    }
    for (const { state, left = "same", right = "same" } of node.files) {
      if (state && state !== "same") node.changed++;
      if (state === "conflict") node.conflicts++;
      node.left ||= left !== "same";
      node.right ||= right !== "same";
      states.add(state);
    }
    const [only] = states;
    if (states.size === 1 && only) node.state = only;
    node.folders.sort((a, b) => byName(a.name, b.name));
    node.files.sort((a, b) => byName(nameOf(a.path), nameOf(b.path)));
  };
  sum(top);
  return top;
}

/** The folders open at the start: those that hold a change, while they are not too many. */
export function openedAt(top: FolderNode, most = 300): string[] {
  const opened: string[] = [];
  // (the outermost first: what is left closed is deep inside)
  for (let level = top.folders.filter((f) => f.changed); level.length; ) {
    if (opened.length + level.length > most) break;
    opened.push(...level.map((f) => f.path));
    level = level.flatMap((f) => f.folders.filter((inner) => inner.changed));
  }
  return opened;
}

export type Pair = "base-left" | "base-right" | "sides";
/** Which two versions of a file tell what became of it: the changed one beside the base, or the two
 * when each side made its own. */
export function pairOf({ state, left, right, merges }: ComparedFile): Pair {
  if (state === "conflict" || merges) return "sides";
  return left === "same" && right !== "same" ? "base-right" : "base-left";
}
