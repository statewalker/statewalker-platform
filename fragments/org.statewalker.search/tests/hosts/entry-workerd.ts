// The search fragment's test application as a Worker on workerd (tests/workerd.test.ts bundles
// it): the same catalog as tests/app.ts, on @statewalker/core.host.workerd's runtime Worker;
// projects stored in the runtime (`sqlite`), the only files backend there.

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog } from "@statewalker/core.sdk";
import { ID, PARTS } from "../../src/api.js";
import { fragments, searchTestApp } from "../app-catalog.js";

// search by parts of words, off by default, is on here: a page would turn it on in Settings
const on = fragments.map((f) =>
  f.id === ID ? { ...f, settings: { ...f.settings, [PARTS]: true } } : f,
);
const worker = runtimeWorker(newCatalog([searchTestApp], on));
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default worker.default;
