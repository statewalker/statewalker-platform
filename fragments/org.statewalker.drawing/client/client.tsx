// The page's half of the drawings: `VectorMap`, a module of its own with MapLibre, loaded the first
// time a drawing is opened.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { lazy, Suspense } from "react";
import { VECTOR_MAP } from "../src/api.js";
import { setPage } from "./page.js";

const Editor = lazy(() => import("./editor.js"));

function VectorMap(props: ComponentProps) {
  return (
    <Suspense fallback={null}>
      <Editor {...props} />
    </Suspense>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(VECTOR_MAP, VectorMap);
}

export function start(context: ClientContext): void {
  setPage(context);
}
