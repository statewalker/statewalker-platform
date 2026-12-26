// Which panel of this page a view's component is drawn in: a file's tab has an id of its own, since
// two tabs may show one file.

import { createContext, useContext } from "react";

export const PanelId = createContext<string | undefined>(undefined);

/** The panel the component is in; its view's id where there is none (a view placed in another, a
 * dialog, a test). */
export const usePanelId = (surfaceId: string): string => useContext(PanelId) ?? surfaceId;

/** The tab a view in a slot is in: files it opens go there (`usePanelId` is that view's own, for
 * its tools and outline). */
export const TabId = createContext<string | undefined>(undefined);
export const useTabId = (surfaceId: string): string => {
  const tab = useContext(TabId);
  const panel = usePanelId(surfaceId);
  return tab ?? panel;
};
