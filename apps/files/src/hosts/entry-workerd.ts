// The Worker on workerd and Cloudflare (wrangler.jsonc, scripts/build.ts): this application's
// catalog on @statewalker/core.host.workerd's runtime Worker.
// The storage backends it enables beside the host's own: src/hosts/backends.ts (S3).
import "./backends.ts";
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.ts";

const worker = runtimeWorker(catalog);
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default worker.default;
