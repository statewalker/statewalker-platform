// The Astro build in an isolate (statewalker-platform#413): the fragment's server part
// runs a build in a Worker its host's Worker Loader loads (`ctx.loader`: the fragment declares `bindings: { loader: true }`), as cellb.dev's
// `loader.ts` and `loaded-builder.ts` do (vendored). The project's config is bundled here, by
// esbuild, which runs none of its code; the config, its integrations and their Vite plugins then
// run in the loaded Worker, whose env is empty: it reaches none of the host's bindings, no Durable
// Object storage and no files but the project's, which it is sent. Nor has it a network: the npm
// registry is read for it, here (./registry.ts). So no project code runs with
// the host's authority, and the build needs no `trustProjectCode()`.

import { esbuild } from "@statewalker/fragment.build-bundle/esbuild";
import type { nodeModulesPackages } from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { astroInLoader, type WorkerLoader } from "./vendor/astro-builder/loader.js";
import { projectPeers } from "./vendor/platform-core/peers.js";

/** The project's files in memory, the ignored ones left out. */
async function inMemory(files: FilesApi, ignored: (path: string) => boolean): Promise<FilesApi> {
  const copy = new MemFilesApi();
  const stack = ["/"];
  while (stack.length) {
    for await (const e of files.list(stack.pop() as string)) {
      if (ignored(e.path.replace(/^\/+/, ""))) continue;
      if (e.kind === "directory") stack.push(e.path);
      else {
        const chunks: Uint8Array[] = [];
        for await (const c of files.read(e.path)) chunks.push(c);
        await copy.write(e.path, chunks);
      }
    }
  }
  return copy;
}

/** Builds the project in a loaded Worker; `ignored`: the paths that are none of its sources. */
export async function buildIsolated(
  loader: WorkerLoader,
  project: FilesApi,
  ignored: (path: string) => boolean,
  { store, npm }: { store: ReturnType<typeof nodeModulesPackages>; npm: boolean },
) {
  // the project's node_modules too: its packages come from them first
  const files = await inMemory(project, (p) =>
    p.split("/").includes("node_modules")
      ? p.split("/").some((s) => s.startsWith("."))
      : ignored(p),
  );
  return astroInLoader({
    loader,
    files,
    esbuild: await esbuild(),
    packages: await projectPeers(store, files),
    registryFetch: (input, init) => fetch(input, init),
    npm,
  });
}
