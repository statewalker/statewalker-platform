// The outlines of what this page's editors and viewers show (core.sdk/client's `outline`), and the
// view the Outline panel follows: the last one worked in (followed.ts). An outline is of the text as
// typed, unsaved.

import { type DocumentOutline, movedOn } from "@statewalker/core.sdk/client";
import { FollowedViews } from "./followed.js";

/** Whether there is anything to list. */
const hasParts = ({ entries, pages }: DocumentOutline) =>
  entries.length > 0 || !!pages?.sizes.length;

export class Outlines extends FollowedViews<DocumentOutline> {
  /** Where to go once its view, brought to the front, publishes again (a phone draws one
   * view at a time). */
  #pending: { panelId: string; to: (outline: DocumentOutline) => void } | undefined;
  #reveal = new Set<(panelId: string) => void>();

  override publish(panelId: string, by: object, outline: DocumentOutline | undefined): void {
    super.publish(panelId, by, outline);
    if (outline && this.#pending?.panelId === panelId) {
      const { to } = this.#pending;
      this.#pending = undefined;
      to(outline);
    }
  }

  /** `by` is no longer drawn: its outline stays while its view is open, shown but not live. */
  retire(by: object): void {
    for (const p of this.published.values()) if (p.by === by) p.by = this;
  }

  /** What a view told, when it is drawn and there is something to list; `but`: not by this one. */
  listed(panelId: string, but?: object): boolean {
    const { by, value } = this.published.get(panelId) ?? {};
    return !!value && by !== this && by !== but && hasParts(value);
  }

  /** Who told the outline of a view. */
  teller = (panelId: string): object | undefined => this.published.get(panelId)?.by;

  /** Brings the followed view to the front, at the entry `id`. */
  go(id: string): void {
    this.#to((outline) => outline.go(id));
  }

  /** Brings the followed view to the front, at a page of its document. */
  goToPage(page: number): void {
    this.#to((outline) => outline.pages?.go(page));
  }

  #to(to: (outline: DocumentOutline) => void): void {
    const shown = this.current();
    if (!shown) return;
    movedOn();
    const { panelId } = shown;
    for (const show of this.#reveal) show(panelId);
    if (shown.by === this) this.#pending = { panelId, to };
    else to(shown.value);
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
