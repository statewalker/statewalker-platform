// The fragment-supervisor test application's Worker: the runtime Worker with its archive store,
// a Worker Loader and the host release's shared modules, which the test builds into
// workerd/shared-modules.json before the Worker (statewalker/statewalker-root#981).
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.js";
// biome-ignore lint/suspicious/noTsIgnore: the file exists once the test wrote it, not before
// @ts-ignore
import shared from "../../workerd/shared-modules.json";

const worker = runtimeWorker(catalog, { shared });
export const {
  AppRuntimeDO,
  FragmentDO,
  ProfileDO,
  ArchiveStoreDO,
  RuntimeEntrypoint,
  LoaderForward,
} = worker;
export default worker.default;
