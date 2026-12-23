// The outlines of what this page's editors and viewers show (core.sdk/client's `outline`), and the
// view the Outline panel follows: the last one worked in (followed.ts). An outline is of the text as
// typed, unsaved.

import type { DocumentOutline } from "@statewalker/core.sdk/client";
import { FollowedViews } from "./followed.js";

export class Outlines extends FollowedViews<DocumentOutline> {
  /** The entry to go to once its view, brought to the front, publishes again (a phone draws one
   * view at a time). */
  #pending: { surfaceId: string; id: string } | undefined;
  #reveal = new Set<(surfaceId: string) => void>();

  override publish(surfaceId: string, by: object, outline: DocumentOutline | undefined): void {
    super.publish(surfaceId, by, outline);
    if (outline && this.#pending?.surfaceId === surfaceId) {
      const { id } = this.#pending;
      this.#pending = undefined;
      outline.go(id);
    }
  }

  /** `by` is no longer drawn: its outline stays while its view is open, shown but not live. */
  retire(by: object): void {
    for (const p of this.published.values()) if (p.by === by) p.by = this;
  }

  /** Brings the followed view to the front, at the entry `id`. */
  go(id: string): void {
    const shown = this.current();
    if (!shown) return;
    const { surfaceId } = shown;
    for (const show of this.#reveal) show(surfaceId);
    if (shown.by === this) this.#pending = { surfaceId, id };
    else shown.value.go(id);
  }

  onReveal(show: (surfaceId: string) => void): () => void {
    this.#reveal.add(show);
    return () => void this.#reveal.delete(show);
  }

  protected override closed(surfaceId: string): void {
    if (this.#pending?.surfaceId === surfaceId) this.#pending = undefined;
  }
}

export const pageOutlines = new Outlines();
