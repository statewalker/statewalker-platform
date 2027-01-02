// Where the selection of each document on the page is (core.sdk/client's `selection`): what
// selection-tools.tsx puts its tools beside.

import type { SelectionPlace } from "@statewalker/core.sdk/client";
import { FollowedViews } from "./followed.js";

export class Selections extends FollowedViews<SelectionPlace> {
  readonly of = (panelId: string): SelectionPlace | undefined => this.published.get(panelId)?.value;

  /** `by` is no longer drawn. */
  retire(by: object): void {
    for (const p of [...this.published.values()])
      if (p.by === by) this.publish(p.panelId, by, undefined);
  }
}

export const pageSelections = new Selections();
