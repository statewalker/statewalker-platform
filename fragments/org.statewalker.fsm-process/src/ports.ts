// The ports the fragment's engine runs on in its instance (engine.ts), apart, so the engine's
// conformance scenarios run on the same ones on every host (tests/conformance/,
// statewalker/statewalker-root#790):
//
//   run files   the instance's storage: a `sqlite` FilesApi of its own Durable Object (`ctx.files`)
//   loader      a bundle's module through the host's Worker Loader where the instance has one
//               (`ctx.loader`: workerd, Cloudflare, CellB), which no host refuses; else `import()`

import type { ServerContext } from "@statewalker/core.kernel";
import {
  type BundleSource,
  importLoader,
  type ProcessLoader,
  type RunFiles,
} from "@statewalker/fsm.process";
import {
  type WorkerLoaderLike,
  workerLoaderProcessLoader,
} from "@statewalker/fsm.process/durable-object";

/** The engine's files in the instance's storage, under `root` (the engine's: `fsm-process`). */
export async function instanceFiles(
  ctx: Pick<ServerContext, "files">,
  root = "fsm-process",
): Promise<RunFiles> {
  return (await ctx.files({ backend: "sqlite", root })) as unknown as RunFiles;
}

/** The instance's process loader over `source`: each bundle in a Worker of its own through the
 * host's Worker Loader when the instance has one, else its module imported. */
export function instanceLoader(
  ctx: Pick<ServerContext, "loader">,
  source: BundleSource,
): ProcessLoader {
  if (!ctx.loader) return importLoader(source);
  return workerLoaderProcessLoader({ loader: ctx.loader as unknown as WorkerLoaderLike, source });
}
