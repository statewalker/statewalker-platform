// The keyed-instances test application as a Worker on workerd (tests/keyed-instances.test.ts).

import { runtimeWorker } from "../../src/workers.js";
import { keyedCatalog } from "./keyed-catalog.js";

const worker = runtimeWorker(keyedCatalog);
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default worker.default;
