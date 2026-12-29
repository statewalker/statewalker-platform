// The code studio's Worker on a host that installs fragments while it runs
// (tests/installs.test.ts, statewalker/statewalker-root#1102): its app runtime under the supervisor,
// its server parts in facets, the archive store, and esbuild for its builders.
import { runtimeSupervisor, runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
// @ts-expect-error: a WASM module of the Worker
import wasmModule from "esbuild-wasm/esbuild.wasm";
import { catalog } from "../../catalog.ts";
// biome-ignore lint/suspicious/noTsIgnore: the build writes both files, not there before
// @ts-ignore
import release from "../../workerd/runtime-release.json";
// biome-ignore lint/suspicious/noTsIgnore: as above
// @ts-ignore
import shared from "../../workerd/shared-modules.json";

useEsbuild(esbuildFrom({ wasmModule: wasmModule as WebAssembly.Module }));

const worker = runtimeWorker(catalog, { shared });
export const {
  FragmentDO,
  ProfileDO,
  ArchiveStoreDO,
  RuntimeEntrypoint,
  LoaderForward,
  workflows,
} = worker;
export const { AppRuntimeDO, RuntimeNamespace, RuntimeSupervision } = runtimeSupervisor(release);
export default worker.default;
