// A site built, in the fragment's server part, with cellb.dev's astro-builder (vendored), over the
// project's files and its output folder, lent for the time of the call.
//
// Where and with whose authority it runs (statewalker-platform#413):
// - in an isolate, where the host gives the fragment a Worker Loader (workerd, Cloudflare, CellB:
//   src/isolate.ts). The project's files are sent to a loaded Worker that holds nothing else; the
//   config, its integrations and their plugins run there.
// - else in this realm, which needs the realm to evaluate code (a `data:` import; Node, CellB and
//   a cross-origin isolated page do, workerd does not) and gives the project's code the host's
//   authority: only on a host whose entry trusts its projects' writers with that (src/trust.ts).
//   The build sets globals of this realm (the project's files for the `fs` shim, the working
//   directory): one build at a time, and each leaves them as it found them.

import { ignoreOf, writeBytes } from "@statewalker/fragment.build/builder";
import { esbuild } from "@statewalker/fragment.build-bundle/esbuild";
import { chainPackages, nodeModulesPackages, npmPackages } from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import type { BuiltSite, Place, SiteFailure } from "./api.js";
import { buildIsolated } from "./isolate.js";
import { projectCodeTrusted } from "./trust.js";
import { astroCompilerFromRegistry } from "./vendor/astro-builder/compiler.js";
import type { WorkerLoader } from "./vendor/astro-builder/loader.js";
import { VFS_GLOBAL } from "./vendor/astro-builder/node-shims.js";
import { buildAstroProject } from "./vendor/astro-builder/project.js";
import { projectPeers } from "./vendor/platform-core/peers.js";

/** Whether this realm evaluates a module from a string, as the config's run needs. */
async function evaluates(): Promise<boolean> {
  try {
    const probe = "data:text/javascript,export default 1";
    const mod = await import(/* @vite-ignore */ probe);
    return mod.default === 1;
  } catch {
    return false;
  }
}

/** Where this host builds a site; `loader`: the Worker Loader it gives, if any. */
export async function placeOf(loader: unknown): Promise<Place> {
  if (loader) return "isolate";
  if (!projectCodeTrusted()) return "untrusted";
  return (await evaluates()) ? "here" : "inert";
}

let queue: Promise<unknown> = Promise.resolve();

/** `build`, after every build started before it, with this realm's globals restored after it. */
function oneAtATime<T>(build: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const g = globalThis as Record<string, unknown>;
    const had = Object.hasOwn(g, "process");
    const proc = g.process as { cwd?: unknown } | undefined;
    const cwd = proc && Object.hasOwn(proc, "cwd") ? proc.cwd : undefined;
    const ownCwd = !!proc && Object.hasOwn(proc, "cwd");
    try {
      return await build();
    } finally {
      delete g[VFS_GLOBAL];
      if (!had) delete g.process;
      else if (proc) {
        if (ownCwd) proc.cwd = cwd;
        else delete proc.cwd;
      }
    }
  });
  queue = run.catch(() => undefined);
  return run;
}

/** A failure as it crosses the instance's RPC. */
function failureOf(e: unknown): SiteFailure {
  const { errors } = e as SiteFailure;
  return {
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
  };
}

/** Builds the site of `files` into `output` (the project's folder `outputPath`); `npm`: packages
 * from the npm registry too, after the project's `node_modules`. */
export async function buildSite(
  loader: unknown,
  files: FilesApi,
  output: FilesApi,
  outputPath: string,
  npm: boolean,
): Promise<BuiltSite> {
  try {
    const place = await placeOf(loader);
    if (place !== "isolate" && place !== "here") throw new Error("This host builds no site");
    const store = npm ? chainPackages(nodeModulesPackages(), npmPackages()) : nodeModulesPackages();
    const built =
      place === "isolate"
        ? await buildIsolated(loader as WorkerLoader, files, await ignoreOf(files, outputPath), {
            store,
            npm,
          })
        : await oneAtATime(async () =>
            buildAstroProject({
              files,
              esbuild: (await esbuild()) as never,
              transform: await astroCompilerFromRegistry(),
              packages: await projectPeers(store, files),
            }),
          );
    // the new site first (the old one keeps serving meanwhile), then what the last build
    // wrote and this one did not (only what a build wrote is ever removed)
    for (const [path, bytes] of built.files) await writeBytes(output, path, bytes);
    for (const dir of ["/server", "/client"])
      if (await output.exists(dir))
        for await (const e of output.list(dir, { recursive: true }))
          if (e.kind === "file" && !built.files.has(e.path)) await output.remove(e.path);
    return { ok: true, routes: built.routes, files: built.files.size };
  } catch (e) {
    return { ok: false, error: failureOf(e) };
  }
}
