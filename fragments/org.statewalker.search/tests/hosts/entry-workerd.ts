// The search fragment's test application as a Worker on workerd (tests/workerd.test.ts bundles
// it): the same catalog as tests/app.ts, on @statewalker/core.host.workerd's runtime Worker;
// projects stored in the runtime (`sqlite`), the only files backend there.

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog } from "@statewalker/core.kernel";
import { fragments, searchTestApp } from "../app-catalog.js";

const worker = runtimeWorker(newCatalog([searchTestApp], fragments));
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default worker.default;
