// The Worker on workerd and Cloudflare (wrangler.jsonc, scripts/build.ts): this application's
// catalog on @statewalker/core.host.workerd's runtime Worker.
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.ts";

const worker = runtimeWorker(catalog);
// `workflows`: the fragments' Workflows' classes, which the build exports by name
// (statewalker/statewalker-root#879): the wiki's background re-index (statewalker-platform#323)
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint, workflows } = worker;
export default worker.default;
