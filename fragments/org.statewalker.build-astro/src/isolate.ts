// The Astro build in an isolate (statewalker-platform#413): the server half of the fragment,
// beside its builder state (`stateServer`), runs a build in a Worker its host's Worker Loader
// loads (`ctx.loader`: the fragment declares `bindings: { loader: true }`), as cellb.dev's
// `loader.ts` and `loaded-builder.ts` do (vendored). The project's config is bundled here, by
// esbuild, which runs none of its code; the config, its integrations and their Vite plugins then
// run in the loaded Worker, whose env is empty: it reaches none of the host's bindings, no Durable
// Object storage and no files but the project's, which it is sent. So no project code runs with
// the host's authority, and the build needs no `trustProjectCode()`.
//
// The runtime's side (`astro.ts`) asks `isolated` first, and sends the project when it is true;
// on a host without a Worker Loader it builds in its own realm, if the host trusts its projects.

import { defineServer, type ServerContext } from "@statewalker/core.kernel";
import { esbuild } from "@statewalker/fragment.build-bundle/esbuild";
import { chainPackages, nodeModulesPackages, npmPackages } from "@statewalker/webrun-bundler";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { astroInLoader, type WorkerLoader } from "./vendor/astro-builder/loader.js";
import { projectPeers } from "./vendor/platform-core/peers.js";
import { unzip, zip } from "./vendor/platform-core/util.js";

/** A build's failure, as it crosses the instance's RPC: esbuild's messages kept. */
export interface IsolatedFailure {
  message: string;
  errors?: { text: string; location?: { file?: string; line?: number; column?: number } | null }[];
}

/** What a build in the isolate answers: the output (a ZIP) and its routes, or why it failed. */
export type IsolatedBuild =
  | { ok: true; files: Uint8Array; routes: number }
  | { ok: false; error: IsolatedFailure };

export const isolateServer = defineServer({
  /** Whether this host gives the fragment a Worker Loader. */
  isolated: (ctx: ServerContext) => !!ctx.loader,

  /** Builds the project (`project`: its files as a ZIP) in a loaded Worker. `npm`: packages from
   * the npm registry too, after the project's `node_modules`. */
  async build(ctx: ServerContext, project: Uint8Array, npm: boolean): Promise<IsolatedBuild> {
    try {
      if (!ctx.loader) throw new Error("This host gives no Worker Loader");
      const files = new MemFilesApi();
      for (const [path, bytes] of await unzip(project)) await files.write(path, [bytes]);
      const store = npm
        ? chainPackages(nodeModulesPackages(), npmPackages())
        : nodeModulesPackages();
      const built = await astroInLoader({
        loader: ctx.loader as unknown as WorkerLoader,
        files,
        esbuild: (await esbuild()) as never,
        packages: await projectPeers(store, files),
        registryFetch: (input, init) => fetch(input, init),
        npm,
      });
      return { ok: true, files: zip(built.files), routes: built.routes };
    } catch (e) {
      const errors = (e as IsolatedFailure).errors;
      return {
        ok: false,
        error: {
          message: String((e as Error)?.message ?? e),
          ...(errors?.length
            ? {
                errors: errors.map((m) => ({
                  text: m.text,
                  location: m.location
                    ? { file: m.location.file, line: m.location.line, column: m.location.column }
                    : null,
                })),
              }
            : {}),
        },
      };
    }
  },
});
