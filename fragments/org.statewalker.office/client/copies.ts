// One document in several tabs of a page (statewalker/statewalker-platform#1105). Each tab has the
// engine's model of its own, so only one of them, the writer, holds unsaved edits: the others show
// the file as it is saved, and can't be typed in. A tab that is shown while the writer is not goes on
// with the writer's edits.

/** A tab's copy of a document. */
export interface Copy {
  /** Whether its tab is in sight; undefined until it is known. */
  shown?: boolean;
  /** Whether it is being saved: its edits stay with it until that ends. */
  busy(): boolean;
  /** Keeps its edits for the copy that goes on, and shows the file as it is saved. */
  leave(): void;
  /** Goes on with the edits a copy kept; whether there are any. */
  take(): boolean;
  /** Another copy saved the file as `bytes`, in place of `before`. */
  saved(bytes: Uint8Array, before: Uint8Array): void;
}

/** The copies of the open documents, by the documents' URIs. */
export class Copies {
  readonly #all = new Map<string, { copies: Set<Copy>; writer?: Copy }>();
  readonly #listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  /** Adds a copy; returns what takes it away, once its own edits are kept. */
  add(uri: string, copy: Copy): () => void {
    const of = this.#all.get(uri) ?? { copies: new Set<Copy>() };
    this.#all.set(uri, of);
    of.copies.add(copy);
    return () => {
      of.copies.delete(copy);
      if (of.writer === copy) of.writer = undefined;
      if (!of.copies.size) this.#all.delete(uri);
      this.settle(uri);
      this.#tell();
    };
  }

  /** Whether another copy holds edits. */
  heldFrom(uri: string, copy: Copy): boolean {
    const writer = this.#all.get(uri)?.writer;
    return !!writer && writer !== copy;
  }

  /** The copy has edits; whether it may: no other one has. */
  claim(uri: string, copy: Copy): boolean {
    const of = this.#all.get(uri);
    if (!of?.copies.has(copy) || of.writer === copy) return true;
    if (of.writer) return false;
    of.writer = copy;
    this.#tell();
    return true;
  }

  /** The copy has no edits any more. */
  release(uri: string, copy: Copy): void {
    const of = this.#all.get(uri);
    if (of?.writer !== copy) return;
    of.writer = undefined;
    this.#tell();
  }

  /** `by` saved the file: the others have it at once, before its change comes back to the page. */
  saved(uri: string, by: Copy, bytes: Uint8Array, before: Uint8Array): void {
    for (const copy of this.#all.get(uri)?.copies ?? []) if (copy !== by) copy.saved(bytes, before);
  }

  /** The edits did not get away from `copy`. */
  keep(uri: string, copy: Copy): void {
    const of = this.#all.get(uri);
    if (!of?.copies.has(copy)) return;
    of.writer = copy;
    this.#tell();
  }

  /** The edits go on in `to`. */
  give(uri: string, to: Copy): void {
    const of = this.#all.get(uri);
    if (!of || of.writer === to || of.writer?.busy()) return;
    of.writer?.leave();
    of.writer = to.take() ? to : undefined;
    this.#tell();
  }

  /** The edits go to a copy in sight when their writer is not, or is gone. */
  settle(uri: string): void {
    const of = this.#all.get(uri);
    if (!of || (of.writer && of.writer.shown !== false)) return;
    const next = [...of.copies].find((copy) => copy.shown);
    if (next) this.give(uri, next);
  }

  /** Knows no document any more: a test's page ended. */
  clear(): void {
    this.#all.clear();
  }

  #tell(): void {
    for (const listener of this.#listeners) listener();
  }
}

/** The tabs of this page that show one document, of which one holds its edits. */
export const copies = new Copies();
