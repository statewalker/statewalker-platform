// The properties of the documents on the page (core.sdk/client's `properties`): what the Properties
// panel shows of the one worked in (properties-panel.tsx), as the Outline panel its parts.

import type { DocumentProperties } from "@statewalker/core.sdk/client";
import { FollowedViews } from "./followed.js";

export class PagesProperties extends FollowedViews<DocumentProperties> {
  /** `by` is no longer drawn: a change would reach nothing. */
  retire(by: object): void {
    for (const p of [...this.published.values()])
      if (p.by === by) this.publish(p.panelId, by, undefined);
  }
}

export const pageProperties = new PagesProperties();
