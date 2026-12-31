// The supervised test application's Worker: the app runtime's supervisor over the host release
// (workerd/runtime-release.json, written by buildWorkerd), and the runtime Worker's other classes.
import { runtimeSupervisor, runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.js";
import release from "../../workerd/runtime-release.json";

const worker = runtimeWorker(catalog);
export const { FragmentDO, ProfileDO, ArchiveStoreDO, AddressesDO, RuntimeEntrypoint } = worker;
export const { AppRuntimeDO, RuntimeNamespace, RuntimeSupervision } = runtimeSupervisor(release);
export default worker.default;
