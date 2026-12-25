// The tabs of this page (tabs.ts), kept for its runtime.

import { notifyError, RUNTIME } from "../connection/index.js";
import { keptTabs, PageTabs } from "./tabs.js";

export const pageTabs = new PageTabs((tabs) => keptTabs.save(RUNTIME, tabs));

/** Opens a file from a view beside the document (its links, say): in the file tab last in front,
 * whose Back returns, or in a new one. A failure is said in a notification. */
export const openFile = (uri: string, { newTab }: { newTab?: boolean } = {}): Promise<void> =>
  pageTabs.open(uri, { from: pageTabs.last()?.id, newTab }).catch((e) => void notifyError(e));
