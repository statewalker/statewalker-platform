// A document worked in where it stands in another view (a drawing in a note): its toolbox over it
// and its tools of the hand beside it, as a tab has them. While the focus is in it, the menu bar,
// the keys, the Outline and the Properties follow it; then the tab it is in again.

import { cn } from "@statewalker/core.ui.view-shadcn";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { pageProperties } from "./document-properties.js";
import { placedDocument } from "./followed.js";
import { pageOutlines } from "./outlines.js";
import { DocumentArea } from "./palettes-view.js";
import { usePanelId, useTabId } from "./panel.js";
import { Toolbox } from "./toolbox.js";
import { keyOwner, pageTools } from "./tools.js";

const follow = (panelId: string) => {
  for (const pages of [pageTools, pageOutlines, pageProperties]) pages.inFront(panelId, true);
};

export function PlacedDocument({
  surfaceId,
  className,
  left,
  children,
}: {
  surfaceId: string;
  className?: string;
  /** The focus went elsewhere in the page's views. */
  left?: () => void;
  children: ReactNode;
}) {
  const panel = usePanelId(surfaceId);
  const tab = useTabId(surfaceId);
  const place = useRef<ReturnType<typeof placedDocument>>(undefined);
  const inside = useRef(false);
  // before its component tells of its tools
  useLayoutEffect(() => {
    const at = placedDocument(panel, tab);
    place.current = at;
    return () => {
      at.gone();
      // gone with the focus in it: the tab is worked in again
      if (inside.current && tab !== panel) follow(tab);
      inside.current = false;
    };
  }, [tab, panel]);
  const leave = () => {
    if (!inside.current) return;
    inside.current = false;
    place.current?.worked(false);
    if (tab !== panel) follow(tab);
    left?.();
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it hears the keys of what is in it
    <div
      data-panel={panel}
      className={cn("flex min-w-0 flex-col", className)}
      onFocus={() => {
        if (inside.current) return;
        inside.current = true;
        place.current?.worked(true);
        follow(panel);
      }}
      // what it is in may keep keys from the page (an editor of rich text)
      onKeyDown={(e) => {
        const { tool } = keyOwner(e.nativeEvent);
        if (!tool || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        tool.run?.();
      }}
      onBlur={(e) => {
        const { relatedTarget: to, currentTarget } = e;
        // to nothing, or to a menu or a field of its own tools, it is still worked in
        if (to instanceof Node && !currentTarget.contains(to) && isInTab(to)) leave();
      }}
    >
      <Toolbox panelId={panel} />
      <DocumentArea panelId={panel}>{children}</DocumentArea>
    </div>
  );
}

/** Whether an element is in a tab's view: a menu, a dialog and the page's bars are not. */
const isInTab = (at: Node) => at instanceof Element && !!at.closest("[data-panel]");
