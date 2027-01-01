// The client half of the SQL pages: a page's component, loaded with the engine when one is opened.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { setPage } from "@statewalker/fragment.sql-tables/page-engine";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { lazy, Suspense } from "react";
import { SQL_PAGE } from "../src/api.js";

const Page = lazy(() => import("./page.js"));

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(SQL_PAGE, (props: ComponentProps) => (
    <Suspense fallback={null}>
      <Page {...props} />
    </Suspense>
  ));
}

export function start(context: ClientContext): void {
  setPage(context);
}
