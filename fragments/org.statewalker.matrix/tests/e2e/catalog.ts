// What the Matrix launcher's test application runs: the application and its fragments.

import { newCatalog } from "@statewalker/core.kernel";
import { fragments, matrixTestApp } from "./application.ts";

export const catalog = newCatalog([matrixTestApp], fragments);
