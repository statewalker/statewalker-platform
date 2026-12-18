// The build fragment's test application as a Worker on workerd (tests/workerd.test.ts bundles
// it): the same catalog as tests/app.ts, the stand-in builder included, on
// @statewalker/core.host.workerd's runtime Worker; projects stored in the runtime (`sqlite`).

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog } from "@statewalker/core.kernel";
import { buildTestApp, FRAGMENTS } from "../app-catalog.js";

const worker = runtimeWorker(newCatalog([buildTestApp], FRAGMENTS));
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default worker.default;
