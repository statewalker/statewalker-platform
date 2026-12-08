// What a view gets from system.workbench (its `ViewPanel`, typed here by its shape so the fragment
// needs no build-time import of the workbench), and a React context carrying the Explorer's panel
// down to the tree, which renders inside an A2UI surface.
import { createContext, useContext } from "react";

export type PanelContextKeys = Record<string, string | number | boolean | undefined>;

export interface ViewPanel {
  readonly id: string;
  readonly viewId: string;
  readonly instance?: string;
  readonly input?: unknown;
  setTitle(title: string): void;
  setDirty(dirty: boolean): void;
  setContext(keys: PanelContextKeys): void;
  onWillClose(handler: () => boolean | Promise<boolean>): () => void;
  isActive(): boolean;
  onDidChangeActive(listener: (active: boolean) => void): () => void;
}

export const PanelContext = createContext<ViewPanel | undefined>(undefined);

export const usePanel = (): ViewPanel | undefined => useContext(PanelContext);
