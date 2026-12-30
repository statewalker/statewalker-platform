// The supervised test application as it was before it had a supervisor: the app runtime in its
// Durable Object itself (tests/runtime-supervisor.test.ts).
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../../supervised-app/catalog.js";

const worker = runtimeWorker(catalog);
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default worker.default;
