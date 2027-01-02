// The extractions' client half: the grid of a definition, loaded when one is opened.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { lazy, Suspense } from "react";
import { GRID_PANEL } from "../src/api.js";
import { setPage } from "./page.js";

const Panel = lazy(() => import("./panel.js"));

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(GRID_PANEL, (props: ComponentProps) => (
    <Suspense fallback={null}>
      <Panel {...props} />
    </Suspense>
  ));
}

export function start(context: ClientContext): void {
  setPage(context);
}
