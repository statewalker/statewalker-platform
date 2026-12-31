// The Worker, whatever host runs it: this application's catalog on @statewalker/core.host.workerd's
// runtime Worker. It installs fragments and applications while it runs
// (statewalker/statewalker-root#966): the app runtime's code is loaded per set of installed
// fragments (`runtimeSupervisor`), their server parts run in facets on the `shared` modules, and
// their builds are kept in `ArchiveStoreDO`. scripts/build.ts writes both files of workerd/.
import "./backends.ts";
import { runtimeSupervisor, runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.ts";
// biome-ignore lint/suspicious/noTsIgnore: the build writes both files, not there before
// @ts-ignore
import release from "../../workerd/runtime-release.json";
// biome-ignore lint/suspicious/noTsIgnore: as above
// @ts-ignore
import shared from "../../workerd/shared-modules.json";

const worker = runtimeWorker(catalog, { shared });
// `workflows`: the fragments' Workflows' classes, which the build exports by name: its builds run
// as jobs (statewalker/statewalker-root#882); `FragmentWorkflow`: those of installed fragments
export const {
  FragmentDO,
  FragmentWorkflow,
  ProfileDO,
  ArchiveStoreDO,
  AddressesDO,
  RuntimeEntrypoint,
  LoaderForward,
  workflows,
} = worker;
export const { AppRuntimeDO, RuntimeNamespace, RuntimeSupervision } = runtimeSupervisor(release);
export default worker.default;
