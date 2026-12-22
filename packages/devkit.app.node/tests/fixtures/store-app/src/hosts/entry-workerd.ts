// The archive-store test application's Worker: the runtime Worker with its archive store.
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.js";

const worker = runtimeWorker(catalog);
export const { AppRuntimeDO, FragmentDO, ProfileDO, ArchiveStoreDO, RuntimeEntrypoint } = worker;
export default worker.default;
