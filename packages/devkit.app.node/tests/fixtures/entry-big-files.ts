// The big files' test application as a Worker on workerd (tests/big-files-workerd.test.ts).

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "./big-files-catalog.js";

const worker = runtimeWorker(catalog);
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint, workflows } = worker;
export default worker.default;
export const {
  FragmentWorkflow__org_example_keeps__download,
  FragmentWorkflow__org_example_other_keeps__download,
  FragmentWorkflow__org_example_silent__download,
} = workflows;
