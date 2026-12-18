// The Astro builder's test application as a Worker on workerd with a Worker Loader
// (tests/workerd.test.ts bundles it; its config binds LOADER): the same catalog as tests/app.ts.
// Its entry does not trust its projects' writers: Astro's config runs in a Worker the loader
// loads, never in this one (statewalker-platform#413). esbuild-wasm gets its WASM as a module of
// the Worker, as a deployment's entry gives it.

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog } from "@statewalker/core.kernel";
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
// a WASM module of the Worker (its config embeds it)
import wasmModule from "esbuild-wasm/esbuild.wasm";
import { astroTestApp, FRAGMENTS } from "../app-catalog.js";

useEsbuild(esbuildFrom({ wasmModule: wasmModule as WebAssembly.Module }));

const worker = runtimeWorker(newCatalog([astroTestApp], FRAGMENTS));
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint, workflows } = worker;
export default worker.default;
// the build fragment's Workflow's class under its name (catalogWorkflows), as an application's
// build generates: its builds are jobs (statewalker/statewalker-root#882)
export const FragmentWorkflow__org_statewalker_build__build =
  workflows.FragmentWorkflow__org_statewalker_build__build;
