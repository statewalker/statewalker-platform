// The tabs of this page (tabs.ts), kept for its runtime.

import type { DocumentPlace } from "@statewalker/core.sdk/client";
import { notifyError, RUNTIME } from "../connection/index.js";
import { pagePlaces } from "./places.js";
import { keptTabs, PageTabs } from "./tabs.js";

export const pageTabs = new PageTabs((tabs) => keptTabs.save(RUNTIME, tabs));

/** Opens a file. From a view beside the files: in the tab that has it already, else in the file tab
 * last in front, whose Back returns. A link in a file: in that file's tab (`from`). In a new tab
 * with `newTab`; with `ownTab` (a place to work at, beside the files one works in) in the tab that
 * has it, else a new one. At `place`, when its editor knows how to go there. A place that names a
 * section alone (a link's `#…`) is looked up: a PDF goes to a page. A failure is said in a
 * notification. */
export async function openFile(
  uri: string,
  {
    from,
    newTab,
    ownTab,
    place,
  }: { from?: string; newTab?: boolean; ownTab?: boolean; place?: DocumentPlace } = {},
): Promise<void> {
  try {
    const panelId = await pageTabs.open(
      uri,
      ownTab ? {} : from ? { from, newTab } : { from: pageTabs.last()?.id, newTab, found: true },
    );
    if (!panelId || !place) return;
    const at = { panelId, surfaceId: pageTabs.surfaceOf(panelId) };
    const { section } = place;
    const alone = section !== undefined && Object.keys(place).length === 1;
    pagePlaces.go(at, alone ? await pageTabs.placeOf(uri, section) : place);
  } catch (e) {
    void notifyError(e);
  }
}
