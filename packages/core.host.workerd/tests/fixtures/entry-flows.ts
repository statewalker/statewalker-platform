// The Workflows test application as a Worker on workerd (tests/fragment-workflows.test.ts),
// exported as an application's src/hosts/entry-workerd.ts and its generated module export it.

import { runtimeWorker } from "../../src/workers.js";
import { catalog } from "./flows-catalog.js";

const worker = runtimeWorker(catalog);
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint, workflows } = worker;
export default worker.default;
// each Workflow's class under its name (catalogWorkflows), as an application's build generates
export const FragmentWorkflow__org_example_flows__count =
  workflows.FragmentWorkflow__org_example_flows__count;
export const FragmentWorkflow__org_example_other_flows__count =
  workflows.FragmentWorkflow__org_example_other_flows__count;
