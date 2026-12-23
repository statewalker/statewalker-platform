// What the EmDash spike's test application runs: the application and its fragments.

import { newCatalog } from "@statewalker/core.sdk";
import { emdashTestApp, fragments } from "./application.ts";

export const catalog = newCatalog([emdashTestApp], fragments);
