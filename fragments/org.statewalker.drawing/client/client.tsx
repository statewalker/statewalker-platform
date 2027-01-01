// The page's half of the drawings: `VectorMap`, a module of its own with MapLibre, loaded the first
// time a drawing is opened, and `VectorNote`, a drawing in a note.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { lazy, Suspense } from "react";
import { VECTOR_MAP, VECTOR_NOTE } from "../src/api.js";
import { setPage } from "./page.js";

const Editor = lazy(() => import("./editor.js"));

const Note = lazy(() => import("./note.js"));

function VectorNote(props: ComponentProps) {
  return (
    <Suspense fallback={null}>
      <Note {...props} />
    </Suspense>
  );
}

function VectorMap(props: ComponentProps) {
  return (
    <Suspense fallback={null}>
      <Editor {...props} />
    </Suspense>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(VECTOR_MAP, VectorMap);
  renderer.component?.(VECTOR_NOTE, VectorNote);
}

export function start(context: ClientContext): void {
  setPage(context);
}
