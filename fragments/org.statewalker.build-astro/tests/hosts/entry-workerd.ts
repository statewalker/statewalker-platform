// The Astro builder's test application as a Worker on workerd (tests/workerd.test.ts bundles it):
// the same catalog as tests/app.ts, on @statewalker/core.host.workerd's runtime Worker. workerd
// evaluates no code, which Astro's config needs: there the build says so.

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog } from "@statewalker/core.kernel";
import { trustProjectCode } from "../../src/trust.js";
import { astroTestApp, FRAGMENTS } from "../app-catalog.js";

// this host's operator trusts its projects' writers with its authority (src/trust.ts)
trustProjectCode();

const worker = runtimeWorker(newCatalog([astroTestApp], FRAGMENTS));
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default worker.default;
