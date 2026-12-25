// The Worker on workerd and Cloudflare: the wiki's test application's catalog on
// @statewalker/core.host.workerd's runtime Worker, with its fragments' Workflows (the
// chain's job), which the build exports by name.
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.ts";

const worker = runtimeWorker(catalog);
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint, workflows } = worker;
export default worker.default;
