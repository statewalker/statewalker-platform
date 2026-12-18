// The client modules builder's test application as a Worker on workerd (tests/workerd.test.ts
// bundles it): the same catalog as tests/app.ts, on @statewalker/core.host.workerd's runtime
// Worker.

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog } from "@statewalker/core.kernel";
import { FRAGMENTS, notebooksTestApp } from "../app-catalog.js";

const worker = runtimeWorker(newCatalog([notebooksTestApp], FRAGMENTS));
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default worker.default;
