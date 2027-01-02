// The page's half of the base maps: `BaseMaps`, loaded with MapLibre the first time it is opened.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { lazy, Suspense } from "react";
import { BASE_MAPS } from "../src/api.js";

let page: ClientContext | undefined;
const Panel = lazy(() => import("./base-maps.js"));

function BaseMaps(props: ComponentProps) {
  return <Suspense fallback={null}>{page && <Panel {...props} page={page} />}</Suspense>;
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(BASE_MAPS, BaseMaps);
}

export function start(context: ClientContext): void {
  page = context;
}
