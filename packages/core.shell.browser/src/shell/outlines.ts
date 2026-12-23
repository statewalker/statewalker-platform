// The outlines of what this page's editors and viewers show (core.sdk/client's `outline`), and the
// view the Outline panel follows: the last one worked in. Page state alone: an outline is of the
// text as typed, unsaved, so the runtime never hears of it.

import type { DocumentOutline } from "@statewalker/core.sdk/client";

type Published = { surfaceId: string; by: object; outline: DocumentOutline };

export class Outlines {
  /** One per view: a view shows one document. */
  #published = new Map<string, Published>();
  #followed: string | undefined;
  /** The entry to go to once its view, brought to the front, publishes again (a phone draws one
   * view at a time). */
  #pending: { surfaceId: string; id: string } | undefined;
  /** The view in front, and whether it is among those worked in. */
  #front: { id: string; worked: boolean } | undefined;
  #listeners = new Set<() => void>();
  #reveal = new Set<(surfaceId: string) => void>();

  /** The outline of what `by`, a component of `surfaceId`, shows; undefined: it has none. */
  publish(surfaceId: string, by: object, outline: DocumentOutline | undefined): void {
    const had = this.#published.get(surfaceId);
    if (!outline) {
      if (had?.by !== by) return;
      this.#published.delete(surfaceId);
    } else {
      this.#published.set(surfaceId, { surfaceId, by, outline });
      // the view was in front before it had an outline (it was still loading)
      if (this.#front?.id === surfaceId) this.#followed = surfaceId;
    }
    this.#emit();
    if (outline && this.#pending?.surfaceId === surfaceId) {
      const { id } = this.#pending;
      this.#pending = undefined;
      outline.go(id);
    }
  }

  /** `by` is no longer drawn: its outline stays while its view is open, shown but not live. */
  retire(by: object): void {
    for (const p of this.#published.values()) if (p.by === by) p.by = this;
  }

  /** The views still open: the others' outlines go. */
  keep(surfaceIds: readonly string[]): void {
    let changed = false;
    for (const id of [...this.#published.keys(), ...(this.#followed ? [this.#followed] : [])])
      if (!surfaceIds.includes(id)) {
        this.#published.delete(id);
        if (this.#followed === id) this.#followed = undefined;
        if (this.#pending?.surfaceId === id) this.#pending = undefined;
        changed = true;
      }
    if (changed) this.#emit();
  }

  /** A view came to the front. The panel follows it when it has an outline, or when it is worked
   * in (`worked`: in the centre), which then has none to show; a panel at the side (the files, the
   * Outline itself) changes nothing. */
  inFront(surfaceId: string, worked: boolean): void {
    this.#front = { id: surfaceId, worked };
    if (!worked && !this.#published.has(surfaceId)) return;
    if (this.#followed === surfaceId) return;
    this.#followed = surfaceId;
    this.#emit();
  }

  /** The view followed and its outline, if it has one. */
  current = (): Published | undefined =>
    this.#followed === undefined ? undefined : this.#published.get(this.#followed);

  /** Brings the followed view to the front, at the entry `id`. */
  go(id: string): void {
    const shown = this.current();
    if (!shown) return;
    const { surfaceId } = shown;
    for (const show of this.#reveal) show(surfaceId);
    if (shown.by === this) this.#pending = { surfaceId, id };
    else shown.outline.go(id);
  }

  onReveal(show: (surfaceId: string) => void): () => void {
    this.#reveal.add(show);
    return () => void this.#reveal.delete(show);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  #emit() {
    for (const l of this.#listeners) l();
  }
}

export const pageOutlines = new Outlines();
