// What the conformance test application's hosts run: the application and its one fragment.

import { newCatalog } from "@statewalker/core.kernel";
import { conformanceApp } from "./application.ts";
import conformance from "./fragment.ts";

export const catalog = newCatalog([conformanceApp], [conformance]);
