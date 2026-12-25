// The outlines of what this page's editors and viewers show (core.sdk/client's `outline`), and the
// view the Outline panel follows: the last one worked in (followed.ts). An outline is of the text as
// typed, unsaved.

import type { DocumentOutline } from "@statewalker/core.sdk/client";
import { FollowedViews } from "./followed.js";

export class Outlines extends FollowedViews<DocumentOutline> {
  /** The entry to go to once its view, brought to the front, publishes again (a phone draws one
   * view at a time). */
  #pending: { panelId: string; id: string } | undefined;
  #reveal = new Set<(panelId: string) => void>();

  override publish(panelId: string, by: object, outline: DocumentOutline | undefined): void {
    super.publish(panelId, by, outline);
    if (outline && this.#pending?.panelId === panelId) {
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
    const { panelId } = shown;
    for (const show of this.#reveal) show(panelId);
    if (shown.by === this) this.#pending = { panelId, id };
    else shown.value.go(id);
  }

  /** The panel shows another view: what the last one told goes. */
  forget(panelId: string): void {
    if (this.published.delete(panelId)) this.emit();
  }

  onReveal(show: (panelId: string) => void): () => void {
    this.#reveal.add(show);
    return () => void this.#reveal.delete(show);
  }

  protected override closed(panelId: string): void {
    if (this.#pending?.panelId === panelId) this.#pending = undefined;
  }
}

export const pageOutlines = new Outlines();
