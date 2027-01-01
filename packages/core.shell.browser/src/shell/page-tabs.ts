// The tabs of this page (tabs.ts), kept for its runtime.

import type { DocumentPlace } from "@statewalker/core.sdk/client";
import { notifyError, RUNTIME } from "../connection/index.js";
import { pagePlaces } from "./places.js";
import { keptTabs, PageTabs } from "./tabs.js";

export const pageTabs = new PageTabs((tabs) => keptTabs.save(RUNTIME, tabs));

/** Opens a file from a view beside the document (its links, say): in the file tab last in front (or `from`),
 * whose Back returns, or in a new one (`newTab`), or in the tab that has it already, else a new one
 * (`ownTab`: a place to work at, beside the files one works in); at `place`, when its editor knows how to go there. A place that
 * names a section alone (a link's `#…`) is looked up: a PDF goes to a page. A failure is said in a
 * notification. */
export async function openFile(
  uri: string,
  {
    from = pageTabs.last()?.id,
    newTab,
    ownTab,
    place,
  }: { from?: string; newTab?: boolean; ownTab?: boolean; place?: DocumentPlace } = {},
): Promise<void> {
  try {
    const panelId = await pageTabs.open(uri, ownTab ? {} : { from, newTab });
    if (!panelId || !place) return;
    const at = { panelId, surfaceId: pageTabs.surfaceOf(panelId) };
    const { section } = place;
    const alone = section !== undefined && Object.keys(place).length === 1;
    pagePlaces.go(at, alone ? await pageTabs.placeOf(uri, section) : place);
  } catch (e) {
    void notifyError(e);
  }
}
