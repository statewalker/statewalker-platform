// The build fragment's test application as a Worker on workerd (tests/workerd.test.ts bundles
// it): the same catalog as tests/app.ts, the stand-in builder included, on
// @statewalker/core.host.workerd's runtime Worker, and its Workflows; projects stored in the
// runtime (`sqlite`).

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog } from "@statewalker/core.kernel";
import { buildTestApp, FRAGMENTS } from "../app-catalog.js";

const worker = runtimeWorker(newCatalog([buildTestApp], FRAGMENTS));
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint, workflows } = worker;
export default worker.default;
// the build fragment's Workflow's class under its name (catalogWorkflows), as an application's
// build generates: its builds are jobs (statewalker/statewalker-root#882)
export const FragmentWorkflow__org_statewalker_build__build =
  workflows.FragmentWorkflow__org_statewalker_build__build;
