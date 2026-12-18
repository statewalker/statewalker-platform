// What the wiki's host test application runs (statewalker/statewalker-root#883): the application
// and its fragments (../app-catalog.ts), host-free.

import { newCatalog } from "@statewalker/core.kernel";
import { fragments, wikiTestApp } from "../app-catalog.ts";

export const catalog = newCatalog([wikiTestApp], fragments);
