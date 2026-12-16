// The explorer's state, kept by the fragment (one explorer): an `ExplorerModel`
// (@statewalker/files.core) over the fragment's storage (the composite FilesApi of its mounts,
// rebuilt when they change), listing folders as the settings say (hidden files, folders first)
// with the contributed file types. The tree renders it (FilesTree of @statewalker/files.view.react);
// the commands change it through the functions below.

import { ExplorerModel, type ExplorerState } from "@statewalker/files.core";
import {
  contributedSettled,
  changed as filesChanged,
  fileTypes,
  mountTitle,
  onChange,
  onMountsChange,
  settingsOf,
  storage,
} from "./files.js";
import { setFallbackSelection } from "./selection.js";

export type { ExplorerState };

/** The fragment's explorer. */
export const explorer = new ExplorerModel({
  storage,
  // A folder in a contributed mount (S3) a reload has not resolved yet waits for it, and an
  // unavailable mount is named in the interface language (statewalker/statewalker-platform#161).
  settled: contributedSettled,
  label: mountTitle,
  listing: () => {
    const { showHidden, foldersFirst } = settingsOf();
    return { showHidden, foldersFirst, fileTypes: fileTypes() };
  },
});

export function explorerState(): ExplorerState {
  return explorer.getState();
}

/** Follow the state outside React. Returns a disposer. */
export function observeExplorer(listener: (state: ExplorerState) => void): () => void {
  return explorer.observe(listener);
}

// The mounts changed (a contributed one appeared, changed or went): the roots follow.
onMountsChange((next) => explorer.setMounts(next));

/** Read the mounts and expand the first one (once). */
export function startExplorer(): Promise<void> {
  return explorer.start();
}

export function expand(uri: string): Promise<void> {
  return explorer.expand(uri);
}

export function collapseAll(): void {
  explorer.collapseAll();
}

export function select(uri: string | undefined): void {
  explorer.select(uri);
}

export function setClipboard(clipboard: ExplorerState["clipboard"]): void {
  explorer.setClipboard(clipboard);
}

/** List every expanded folder again; drop the listings of the others. */
export function refresh(): Promise<void> {
  return explorer.refresh();
}

/** Expand the folders down to `uri` and select it. */
export function reveal(uri: string): Promise<void> {
  return explorer.reveal(uri);
}

/**
 * An entry moved (renamed) or removed (`to` undefined): the state follows, and the folders whose
 * listings changed are told (the explorer and the panels list them again).
 */
export function entryMoved(from: string, to?: string): void {
  filesChanged(...explorer.entryMoved(from, to));
}

// The explorer lists a changed folder again while it is shown (expanded, or a root).
onChange((folders) => explorer.changed(folders));

// The commands' selection is the Explorer's while no file panel is the source (selection.ts).
setFallbackSelection(() => {
  const { selected } = explorer.getState();
  return { uris: selected ? [selected] : [] };
});
