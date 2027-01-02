// The documents of this page with edits their file does not hold yet. A text saves itself as it is
// typed; a document that is saved as a whole (Word) tells here that it has edits, and how they are
// saved, so that what works on its file (a version of it, a restore) can save them first.

import { useSyncExternalStore } from "react";

/** Saves the edits: whether the file holds them now (not when the person has to be asked). */
type Save = () => Promise<boolean>;

export class UnsavedEdits {
  readonly #held = new Map<string, Set<Save>>();
  readonly #closed = new WeakSet<Save>();
  readonly #listeners = new Set<() => void>();

  /** The document `uri` has edits, until the returned function is called. */
  hold(uri: string, save: Save): () => void {
    const held = this.#held.get(uri) ?? new Set();
    this.#held.set(uri, held.add(save));
    this.#tell();
    return () => {
      if (!held.delete(save)) return;
      if (!held.size && this.#held.get(uri) === held) this.#held.delete(uri);
      this.#tell();
    };
  }

  has = (uri: string): boolean => this.#held.has(uri);

  /** The document `uri` was closed and its edits kept, until the returned function is called. */
  leave = (uri: string): (() => void) => {
    const save: Save = async () => false;
    this.#closed.add(save);
    return this.hold(uri, save);
  };

  /** Whether `uri` has edits that no open document can save: it has to be opened first. */
  left = (uri: string): boolean => {
    const held = this.#held.get(uri);
    return !!held && [...held].every((save) => this.#closed.has(save));
  };

  /** Saves the edits of `uri`, if it has any; whether none is left. */
  async save(uri: string): Promise<boolean> {
    for (const save of [...(this.#held.get(uri) ?? [])]) if (!(await save())) return false;
    return true;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
  #tell(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}

export const unsavedEdits = new UnsavedEdits();

/** Whether the document `uri` has edits its file does not hold. */
export const useUnsaved = (uri: string): boolean =>
  useSyncExternalStore(unsavedEdits.subscribe, () => unsavedEdits.has(uri));

/** Whether those edits are of a document that was closed with them (`UnsavedEdits.left`). */
export const useUnsavedLeft = (uri: string): boolean =>
  useSyncExternalStore(unsavedEdits.subscribe, () => unsavedEdits.left(uri));
