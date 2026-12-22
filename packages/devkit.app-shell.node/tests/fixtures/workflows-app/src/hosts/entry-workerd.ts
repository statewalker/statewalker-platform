// The run-time Workflows test application's Worker (statewalker/statewalker-root#983): both
// supervisors, over the host release (workerd/runtime-release.json, written by buildWorkerd) and
// the facets' shared modules (workerd/shared-modules.json, written by the test), and the host's
// one Workflow class. Nothing here names a fragment.
import { runtimeSupervisor, runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.js";
import release from "../../workerd/runtime-release.json";
// biome-ignore lint/suspicious/noTsIgnore: the file exists once the test wrote it, not before
// @ts-ignore
import shared from "../../workerd/shared-modules.json";

const worker = runtimeWorker(catalog, { shared });
export const {
  FragmentDO,
  FragmentWorkflow,
  ProfileDO,
  ArchiveStoreDO,
  RuntimeEntrypoint,
  LoaderForward,
} = worker;
export const { AppRuntimeDO, RuntimeNamespace, RuntimeSupervision } = runtimeSupervisor(release);
export default worker.default;
