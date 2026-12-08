// What the Markdown fragment's views share inside its client module: the text being edited per
// file (so the preview shows unsaved edits live), the file the outline follows (the last active
// Markdown editor), and how to reveal a line in an editor or a heading in a preview.

type Listener = () => void;

/** A document as an editor holds it: its text, and how to move the editor to a line. */
interface Doc {
  text: string;
  /** The editor's cursor line, 0-based. */
  line?: number;
  reveal?: (line: number) => void;
}

const docs = new Map<string, Doc>();
const previews = new Map<string, Set<(heading: number) => void>>();
const listeners = new Set<Listener>();
let active: string | undefined;
let version = 0;

function changed() {
  version++;
  for (const listener of [...listeners]) listener();
}

export const markdownStore = {
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Bumps on every change (for `useSyncExternalStore`). */
  version: () => version,

  /** The text an open editor holds for `uri`, if one does. */
  text: (uri: string): string | undefined => docs.get(uri)?.text,
  /** An editor's text changed (or it opened). */
  setText(uri: string, text: string, reveal?: (line: number) => void) {
    const doc = docs.get(uri);
    if (doc && doc.text === text && (!reveal || doc.reveal === reveal)) return;
    docs.set(uri, { ...doc, text, reveal: reveal ?? doc?.reveal });
    changed();
  },
  /** The 0-based line of the editor's cursor, if an editor holds `uri`. */
  cursor: (uri: string): number | undefined => docs.get(uri)?.line,
  setCursor(uri: string, line: number) {
    const doc = docs.get(uri);
    if (!doc || doc.line === line) return;
    doc.line = line;
    changed();
  },
  /** An editor closed: previews read the file again. */
  forget(uri: string) {
    if (!docs.delete(uri)) return;
    changed();
  },
  /** A file was renamed while open. */
  rename(from: string, to: string) {
    const doc = docs.get(from);
    if (!doc) return;
    docs.delete(from);
    docs.set(to, doc);
    if (active === from) active = to;
    changed();
  },

  /** The Markdown file the outline follows. */
  active: () => active,
  setActive(uri: string | undefined) {
    if (active === uri) return;
    active = uri;
    changed();
  },

  /** Move the editor of `uri` to 0-based `line` (and every preview of it to heading `heading`). */
  reveal(uri: string, line: number, heading: number) {
    docs.get(uri)?.reveal?.(line);
    for (const scroll of previews.get(uri) ?? []) scroll(heading);
  },
  /** A preview of `uri` scrolls to its `heading`-th heading when the outline asks. */
  onRevealHeading(uri: string, scroll: (heading: number) => void): () => void {
    const set = previews.get(uri) ?? new Set<(heading: number) => void>();
    previews.set(uri, set);
    set.add(scroll);
    return () => {
      set.delete(scroll);
      if (set.size === 0) previews.delete(uri);
    };
  },
};
