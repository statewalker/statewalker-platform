// Opening a file at a place of it (a search result's page, slide, rows, lines): what the page's
// editors and viewers told of how to go to one (core.sdk/client's `places`), and the place a tab was
// asked for, kept until its document can go there.

import type { DocumentPlace, GoToPlace } from "@statewalker/core.sdk/client";

import { viewStates } from "./view-states.js";

/** A document as a panel of this page shows it: a tab shows one after another. */
export interface ShownDocument {
  panelId: string;
  surfaceId: string;
}

const same = (a: ShownDocument, b: ShownDocument) =>
  a.panelId === b.panelId && a.surfaceId === b.surfaceId;

export class Places {
  /** By the component that told it. */
  readonly #told = new Map<object, ShownDocument & { go: GoToPlace }>();
  /** The place last asked for, while its document is not ready. */
  #asked: (ShownDocument & { place: DocumentPlace }) | undefined;

  /** What `by`, a component that shows `at`, tells; undefined: nothing any more. */
  publish(at: ShownDocument, by: object, go: GoToPlace | undefined): void {
    if (!go) {
      this.retire(by);
      return;
    }
    this.#told.set(by, { ...at, go });
    if (!this.#asked || !same(this.#asked, at)) return;
    const { place } = this.#asked;
    this.#asked = undefined;
    // once what told it is in the page
    queueMicrotask(() => go(place));
  }

  /** `by` is no longer drawn. */
  retire(by: object): void {
    this.#told.delete(by);
  }

  /** Shows `place` in the document `at`, at once or as soon as it can. */
  go(at: ShownDocument, place: DocumentPlace): void {
    viewStates.going(at.surfaceId);
    const shown = [...this.#told.values()].find((told) => same(told, at));
    this.#asked = shown ? undefined : { ...at, place };
    shown?.go(place);
  }
}

export const pagePlaces = new Places();
