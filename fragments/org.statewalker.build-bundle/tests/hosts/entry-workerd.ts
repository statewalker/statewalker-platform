// The server bundle builder's test application as a Worker on workerd (tests/workerd.test.ts
// bundles it): the same catalog as tests/app.ts, on @statewalker/core.host.workerd's runtime
// Worker; esbuild-wasm given its WASM as a module of the Worker (workerd compiles no WASM from
// bytes), as a deployment's entry gives it.

import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { newCatalog } from "@statewalker/core.kernel";
// @ts-expect-error: a WASM module of the Worker (its config embeds it)
import wasmModule from "esbuild-wasm/esbuild.wasm";
import { esbuildFrom, useEsbuild } from "../../src/esbuild.js";
import { bundleTestApp, FRAGMENTS } from "../app-catalog.js";

useEsbuild(esbuildFrom({ wasmModule: wasmModule as WebAssembly.Module }));

const worker = runtimeWorker(newCatalog([bundleTestApp], FRAGMENTS));
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint, workflows } = worker;
export default worker.default;
// the build fragment's Workflow's class under its name (catalogWorkflows), as an application's
// build generates: its builds are jobs (statewalker/statewalker-root#882)
export const FragmentWorkflow__org_statewalker_build__build =
  workflows.FragmentWorkflow__org_statewalker_build__build;
