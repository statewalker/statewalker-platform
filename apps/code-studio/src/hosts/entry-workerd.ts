// The Worker on workerd and Cloudflare (wrangler.jsonc, scripts/build.ts): this application's
// catalog on @statewalker/core.host.workerd's runtime Worker. Its builds and its language service
// need what a host gives them (esbuild's WASM, TypeScript's libraries): not set up here yet, so on
// workerd the builders and the TypeScript commands say so (the README's hosts).
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.ts";

const worker = runtimeWorker(catalog);
// `workflows`: the fragments' Workflows' classes, which the build exports by name: its builds run
// as jobs (statewalker/statewalker-root#882)
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint, workflows } = worker;
export default worker.default;
