// What "the selection" is for the commands that act on it (no `uri` given): the Explorer's, or
// that of the file panel the user last worked in. A view that takes the focus, a click or a
// right click makes itself the source; the Explorer is the source when no panel is.
// Commands also ask the panels to select what they created or wrote (`requestSelect`).

export interface FilesSelection {
  /** The selected entries, in the view's order. */
  readonly uris: readonly string[];
  /** The folder new entries go to, when the view knows it (a panel's folder). */
  readonly folder?: string;
}

type Source = () => FilesSelection;

let source: Source | undefined;
let fallback: Source = () => ({ uris: [] });

/** The Explorer's selection: the source while no panel is. */
export function setFallbackSelection(explorer: Source): void {
  fallback = explorer;
}

/** Make `next` the selection's source (undefined: back to the Explorer). */
export function setSelectionSource(next: Source | undefined): void {
  source = next;
}

/** Stop being the source (a panel closing): back to the Explorer if `which` was it. */
export function releaseSelectionSource(which: Source): void {
  if (source === which) source = undefined;
}

export function currentSelection(): FilesSelection {
  return (source ?? fallback)();
}

type SelectListener = (uris: readonly string[]) => void;
const selectListeners = new Set<SelectListener>();

/** Ask the panels showing these entries' folder to select them. */
export function requestSelect(...uris: string[]): void {
  for (const listener of [...selectListeners]) listener(uris);
}

export function onSelectRequest(listener: SelectListener): () => void {
  selectListeners.add(listener);
  return () => {
    selectListeners.delete(listener);
  };
}
