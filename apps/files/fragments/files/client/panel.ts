// A React context carrying the Explorer's panel (system.workbench's `ViewPanel`, typed by the
// shared client API) down to the tree, which renders inside an A2UI surface.
import type { ViewPanel } from "@statewalker/client.core";
import { createContext, useContext } from "react";

export const PanelContext = createContext<ViewPanel | undefined>(undefined);

export const usePanel = (): ViewPanel | undefined => useContext(PanelContext);
