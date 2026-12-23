// The Worker on workerd: the CamelRun spike's test application's catalog on
// @statewalker/core.host.workerd's runtime Worker (the page's build bundles it).
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.ts";

const worker = runtimeWorker(catalog);
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint, workflows } = worker;
export default worker.default;
