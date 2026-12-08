// The explorer's state, kept by the fragment (one explorer): which folders are expanded, their
// listings, the selection, the clipboard (copy or cut), and the folder a drag hovers. Views follow
// it with `useExplorer` (useSyncExternalStore); the commands change it.

import {
  type EntryInfo,
  isWithin,
  type MountInfo,
  parentOf,
  pathOf,
  rebase,
  uriOf,
} from "@statewalker/files.core";
import { useSyncExternalStore } from "react";
import { changed as filesChanged, list, mounts, onChange, onMountsChange } from "./files.js";
import { setFallbackSelection } from "./selection.js";

export interface ExplorerState {
  /** The mount roots, in order. */
  readonly roots: readonly string[];
  /** The mounts behind the roots (title, icon, whether available and why not). */
  readonly mounts: readonly MountInfo[];
  readonly expanded: ReadonlySet<string>;
  /** Each listed folder's entries, by URI. */
  readonly children: ReadonlyMap<string, readonly EntryInfo[]>;
  /** Why a folder could not be listed, by URI. */
  readonly errors: ReadonlyMap<string, string>;
  readonly selected?: string;
  readonly clipboard?: { readonly uris: readonly string[]; readonly mode: "copy" | "cut" };
  /** The folder a drag hovers (drop target). */
  readonly dropTarget?: string;
}

let state: ExplorerState = {
  roots: [],
  mounts: [],
  expanded: new Set(),
  children: new Map(),
  errors: new Map(),
};
const listeners = new Set<() => void>();

function set(next: Partial<ExplorerState>): void {
  state = { ...state, ...next };
  for (const listener of [...listeners]) listener();
}

export function explorerState(): ExplorerState {
  return state;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The explorer's state, re-rendering on change. */
export function useExplorer(): ExplorerState {
  return useSyncExternalStore(subscribe, explorerState, explorerState);
}

/** Follow the state outside React. Returns a disposer. */
export function observeExplorer(listener: (state: ExplorerState) => void): () => void {
  return subscribe(() => listener(state));
}

let started: Promise<void> | undefined;

const rootOf = (mount: MountInfo) => uriOf(`/${mount.id}`);

/**
 * The mounts changed (a contributed one appeared, changed or went): the roots follow, what was
 * under a gone or unavailable mount is dropped, and the shown folders of the others listed again.
 */
function mountsChanged(next: readonly MountInfo[]): void {
  const roots = next.map(rootOf);
  const usable = new Set(next.filter((m) => m.status === "ready").map(rootOf));
  const keep = (uri: string) => [...usable].some((root) => isWithin(uri, root));
  const expanded = new Set([...state.expanded].filter(keep));
  // A mount that came back (or appeared) where it was expanded before lists again on expand.
  const children = new Map([...state.children].filter(([uri]) => keep(uri)));
  const errors = new Map([...state.errors].filter(([uri]) => keep(uri)));
  const selected =
    state.selected && roots.some((r) => isWithin(state.selected ?? "", r))
      ? state.selected
      : undefined;
  const clip = state.clipboard?.uris.filter(keep);
  set({
    roots,
    mounts: next,
    expanded,
    children,
    errors,
    selected,
    clipboard: state.clipboard && clip?.length ? { ...state.clipboard, uris: clip } : undefined,
  });
  for (const uri of expanded) void load(uri);
}

onMountsChange((next) => {
  if (started) mountsChanged(next);
});

/** Read the mounts and expand the first one (once). */
export function startExplorer(): Promise<void> {
  started ??= (async () => {
    const known = await mounts();
    const all = known.map(rootOf);
    set({ roots: all, mounts: known, expanded: new Set(all.slice(0, 1)) });
    await Promise.all(all.slice(0, 1).map(load));
  })();
  return started;
}

/** List a folder into the state. */
export async function load(uri: string): Promise<void> {
  try {
    const entries = await list(uri);
    const children = new Map(state.children);
    children.set(uri, entries);
    const errors = new Map(state.errors);
    errors.delete(uri);
    set({ children, errors });
  } catch (error) {
    const errors = new Map(state.errors);
    errors.set(uri, error instanceof Error ? error.message : String(error));
    set({ errors });
  }
}

export async function expand(uri: string): Promise<void> {
  if (!state.expanded.has(uri)) set({ expanded: new Set([...state.expanded, uri]) });
  await load(uri);
}

export function collapse(uri: string): void {
  if (!state.expanded.has(uri)) return;
  const expanded = new Set(state.expanded);
  expanded.delete(uri);
  set({ expanded });
}

export async function toggle(uri: string): Promise<void> {
  if (state.expanded.has(uri)) collapse(uri);
  else await expand(uri);
}

export function collapseAll(): void {
  set({ expanded: new Set() });
}

export function select(uri: string | undefined): void {
  if (state.selected !== uri) set({ selected: uri });
}

export function setClipboard(clipboard: ExplorerState["clipboard"]): void {
  set({ clipboard });
}

export function setDropTarget(uri: string | undefined): void {
  if (state.dropTarget !== uri) set({ dropTarget: uri });
}

/** List every expanded folder again; drop the listings of the others. */
export async function refresh(): Promise<void> {
  const known = await mounts();
  set({ roots: known.map(rootOf), mounts: known });
  const children = new Map(state.children);
  for (const uri of children.keys()) if (!state.expanded.has(uri)) children.delete(uri);
  set({ children });
  await Promise.all([...state.expanded].map(load));
}

/** Expand the folders down to `uri` and select it. */
export async function reveal(uri: string): Promise<void> {
  const segments = pathOf(uri).split("/").filter(Boolean);
  for (let i = 1; i < segments.length; i++)
    await expand(uriOf(`/${segments.slice(0, i).join("/")}`));
  select(uri);
}

/**
 * An entry moved (renamed) or removed (`to` undefined): the state follows, the expanded folders,
 * the selection and the clipboard inside it re-keyed or dropped.
 */
export function entryMoved(from: string, to?: string): void {
  const move = (uri: string) =>
    isWithin(uri, from) ? (to ? rebase(uri, from, to) : undefined) : uri;
  const expanded = new Set<string>();
  for (const uri of state.expanded) {
    const next = move(uri);
    if (next) expanded.add(next);
  }
  const selected = state.selected ? move(state.selected) : undefined;
  const clip = state.clipboard?.uris.flatMap((uri) => move(uri) ?? []);
  set({
    expanded,
    selected,
    clipboard: state.clipboard && clip?.length ? { ...state.clipboard, uris: clip } : undefined,
  });
  filesChanged(parentOf(from), ...(to ? [parentOf(to)] : []));
}

// The explorer lists a changed folder again while it is shown (expanded, or a root).
onChange((folders) => {
  for (const folder of folders)
    if (state.expanded.has(folder) || state.children.has(folder)) void load(folder);
});

// The commands' selection is the Explorer's while no file panel is the source (selection.ts).
setFallbackSelection(() => ({ uris: state.selected ? [state.selected] : [] }));
