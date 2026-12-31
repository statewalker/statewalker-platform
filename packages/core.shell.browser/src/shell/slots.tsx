// The title row of a view at the page's start, where the view draws its own buttons (`TitleTools`):
// no row of theirs is taken from what it lists.

import { SameScope } from "@statewalker/core.ui.view-shadcn";
import { type ReactNode, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { usePanelId } from "./panel.js";

const rows = new Map<string, HTMLElement>();
const listeners = new Set<() => void>();

/** The title rows that take a view's buttons, by panel. */
export const titleRows = {
  /** The row of the panel, until the returned function is called. */
  give(panelId: string, row: HTMLElement): () => void {
    const tell = () => {
      for (const listener of listeners) listener();
    };
    rows.set(panelId, row);
    tell();
    return () => {
      if (rows.get(panelId) !== row) return;
      rows.delete(panelId);
      tell();
    };
  },
  of: (panelId: string): HTMLElement | undefined => rows.get(panelId),
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/** Buttons of a view: in the title row of its panel where that has room for them (at the page's
 * start), else where they stand. */
export function TitleTools({ surfaceId, children }: { surfaceId: string; children: ReactNode }) {
  const panel = usePanelId(surfaceId);
  const row = useSyncExternalStore(titleRows.subscribe, () => titleRows.of(panel));
  return row ? createPortal(<SameScope>{children}</SameScope>, row) : children;
}
