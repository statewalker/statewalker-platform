// The Worker on workerd and Cloudflare (wrangler.jsonc, scripts/build.ts): this application
// catalog on @statewalker/core.host.workerd's runtime Worker.
import "./backends.ts";
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../apps/catalog.ts";

const worker = runtimeWorker(catalog);
export const { AppRuntimeDO, FragmentDO, ProfileDO } = worker;
export default worker.default;
