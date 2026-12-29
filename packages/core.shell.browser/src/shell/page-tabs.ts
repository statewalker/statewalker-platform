// The tabs of this page (tabs.ts), kept for its runtime.

import type { DocumentPlace } from "@statewalker/core.sdk/client";
import { notifyError, RUNTIME } from "../connection/index.js";
import { pagePlaces } from "./places.js";
import { keptTabs, PageTabs } from "./tabs.js";

export const pageTabs = new PageTabs((tabs) => keptTabs.save(RUNTIME, tabs));

/** Opens a file from a view beside the document (its links, say): in the file tab last in front (or `from`),
 * whose Back returns, or in a new one; at `place`, when its editor knows how to go there. A failure
 * is said in a notification. */
export async function openFile(
  uri: string,
  {
    from = pageTabs.last()?.id,
    newTab,
    place,
  }: { from?: string; newTab?: boolean; place?: DocumentPlace } = {},
): Promise<void> {
  try {
    const panelId = await pageTabs.open(uri, { from, newTab });
    if (panelId && place) pagePlaces.go({ panelId, surfaceId: pageTabs.surfaceOf(panelId) }, place);
  } catch (e) {
    void notifyError(e);
  }
}
