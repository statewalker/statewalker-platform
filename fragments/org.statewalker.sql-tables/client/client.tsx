// The SQL fragment's client half: the view's panel, loaded with its editor when a file is opened.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { lazy, Suspense } from "react";
import { SQL_PANEL, SQL_RESULT } from "../src/api.js";
import { setPage } from "./page.js";

const Panel = lazy(() => import("./panel.js"));
const Result = lazy(() => import("./result.js"));

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(SQL_PANEL, (props: ComponentProps) => (
    <Suspense fallback={null}>
      <Panel {...props} />
    </Suspense>
  ));
  renderer.component?.(SQL_RESULT, (props: ComponentProps) => (
    <Suspense fallback={null}>
      <Result {...props} />
    </Suspense>
  ));
}

export function start(context: ClientContext): void {
  setPage(context);
}
