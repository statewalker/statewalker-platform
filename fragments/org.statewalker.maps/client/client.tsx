// The page's half of the maps: `MapEditor`, loaded with MapLibre the first time a map is opened, and
// `MapNote`, a map in a note.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { lazy, Suspense } from "react";
import { MAP_EDITOR, MAP_NOTE } from "../src/api.js";

let page: ClientContext | undefined;
const Editor = lazy(() => import("./editor.js"));
const Note = lazy(() => import("./note.js"));

function MapEditor(props: ComponentProps) {
  return <Suspense fallback={null}>{page && <Editor {...props} page={page} />}</Suspense>;
}
function MapNote(props: ComponentProps) {
  return <Suspense fallback={null}>{page && <Note {...props} page={page} />}</Suspense>;
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(MAP_EDITOR, MapEditor);
  renderer.component?.(MAP_NOTE, MapNote);
}

export function start(context: ClientContext): void {
  page = context;
}
