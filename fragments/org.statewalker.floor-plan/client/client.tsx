// The page's half of the floor plans: `PlanModel`, a module of its own with three.js, loaded the
// first time a plan is shown in three dimensions.

import type { ClientRenderer } from "@statewalker/core.sdk/client";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { lazy, Suspense } from "react";
import { PLAN_MODEL } from "../src/api.js";

const Model = lazy(() => import("./model.js"));

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(PLAN_MODEL, (props: ComponentProps) => (
    <Suspense fallback={null}>
      <Model {...props} />
    </Suspense>
  ));
}
