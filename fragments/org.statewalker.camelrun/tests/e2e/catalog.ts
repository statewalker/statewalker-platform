// What the CamelRun spike's test application runs: the application and its fragments.

import { newCatalog } from "@statewalker/core.sdk";
import { camelrunTestApp, fragments } from "./application.ts";

export const catalog = newCatalog([camelrunTestApp], fragments);
