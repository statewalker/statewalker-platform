// The SQL fragment's client half: the view's panel, loaded with its editor when a file is opened.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { lazy, Suspense } from "react";
import { SQL_PANEL } from "../src/api.js";
import { setPage } from "./page.js";

const Panel = lazy(() => import("./panel.js"));

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(SQL_PANEL, (props: ComponentProps) => (
    <Suspense fallback={null}>
      <Panel {...props} />
    </Suspense>
  ));
}

export function start(context: ClientContext): void {
  setPage(context);
}
