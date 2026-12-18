// The Astro site's pipeline (statewalker/statewalker-root#859): one map builder over the sources
// whose only working task is the Astro config's. It builds the whole site with cellb.dev's
// astro-builder (vendored), reading the project through a FilesApi that records every path the
// build asked for; each is then read from the engine's sources, so those reads are the task's
// dependencies: editing a page or a component builds the site again, editing a file the build
// never read does not. The output replaces what the last build wrote. A build that fails reports
// its problem (esbuild's errors at their file and line) and keeps the last good site.
//
// Where and with whose authority it runs (statewalker-platform#413):
// - in an isolate, where the host gives the fragment a Worker Loader (workerd, Cloudflare, CellB:
//   `isolate`, the fragment's server half, src/isolate.ts). The project's files are sent to a
//   loaded Worker that holds nothing else; the config, its integrations and their plugins run
//   there. Every file of the project is the task's dependency (the isolate reads them all).
// - else in this realm, which needs the realm to evaluate code (a `data:` import; Node, CellB and
//   a cross-origin isolated page do, workerd does not) and gives the project's code the host's
//   authority: only on a host whose entry trusts its projects' writers with that (src/trust.ts).
//   The build sets globals of this realm (the project's files for the `fs` shim, the working
//   directory): one build at a time, and each leaves them as it found them.
// Elsewhere the build is one problem at the config, and no project code runs.

import { type BuildTarget, PROBLEMS, type Problem, SOURCES } from "@statewalker/fragment.build/api";
import { ignoreOf, reportProblems, writeBytes } from "@statewalker/fragment.build/builder";
import { esbuild } from "@statewalker/fragment.build-bundle/esbuild";
import type { BuilderDef } from "@statewalker/webrun-builder";
import { chainPackages, nodeModulesPackages, npmPackages } from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import { ASTRO_CONFIGS, type AstroConfig, ID } from "./api.js";
import type { IsolatedBuild } from "./isolate.js";
import { projectCodeTrusted } from "./trust.js";
import { astroCompilerFromRegistry } from "./vendor/astro-builder/compiler.js";
import { VFS_GLOBAL } from "./vendor/astro-builder/node-shims.js";
import { buildAstroProject } from "./vendor/astro-builder/project.js";
import { projectPeers } from "./vendor/platform-core/peers.js";
import { unzip, zip } from "./vendor/platform-core/util.js";

/** Where a build runs isolated: the fragment's server half (src/isolate.ts), through its link. */
export interface AstroIsolate {
  /** Whether the host gives a Worker Loader. */
  isolated(): Promise<boolean>;
  /** Builds the project (its files as a ZIP) in a loaded Worker. */
  build(project: Uint8Array, npm: boolean): Promise<IsolatedBuild>;
}

const DEF = "astro";
const OUTPUTS = "sites";
/** The project's files, one row each whose value never changes: listed, it changes when a file
 * is added or removed, not when one is edited. */
const PRESENT = "present";
const PRESENT_DEF = "astro-files";

/** The project's files as the build reads them, every path asked for heard (read or not). */
function reading(files: FilesApi, heard: Set<string>): FilesApi {
  const reads = new Set(["read", "stats", "exists", "list"]);
  return new Proxy(files, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (reads.has(String(prop)))
        return (path: string, ...rest: unknown[]) => {
          heard.add(String(path).replace(/^\/+/, ""));
          return value.call(target, path, ...rest);
        };
      return value.bind(target);
    },
  });
}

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

interface EsbuildMessage {
  text: string;
  location?: { file?: string; line?: number; column?: number } | null;
}

const projectPath = (file: string | undefined) => {
  const id = (file ?? "")
    .replace(/^webrun:/, "")
    .replace(/^~\//, "")
    .replace(/^\/app\//, "");
  return id.startsWith("npm:") ? "" : id;
};

function problemsOf(e: unknown, config: string): Problem[] {
  const errors = (e as { errors?: EsbuildMessage[] }).errors;
  if (errors?.length)
    return errors.map((m) => ({
      builder: ID,
      path: projectPath(m.location?.file) || config,
      ...(m.location?.line ? { line: m.location.line, column: (m.location.column ?? 0) + 1 } : {}),
      severity: "error" as const,
      message: m.text,
    }));
  return [
    { builder: ID, path: config, severity: "error", message: String((e as Error)?.message ?? e) },
  ];
}

/** The project's files (the ignored ones left out) as a ZIP, each read through `files`. */
async function projectZip(files: FilesApi, ignored: (path: string) => boolean) {
  const entries: [string, Uint8Array][] = [];
  const stack = ["/"];
  while (stack.length) {
    const at = stack.pop() as string;
    for await (const e of files.list(at)) {
      if (ignored(e.path.replace(/^\/+/, ""))) continue;
      if (e.kind === "directory") stack.push(e.path);
      else {
        const chunks: Uint8Array[] = [];
        for await (const c of files.read(e.path)) chunks.push(c);
        entries.push([e.path, new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer())]);
      }
    }
  }
  return zip(entries);
}

/** The site's builders; `isolate`: the fragment's server half, which builds in a Worker Loader
 * where the host gives one (none: this realm only). */
export function pipeline(target: BuildTarget, isolate?: AstroIsolate): BuilderDef[] {
  const config = target.config as AstroConfig;
  return [
    {
      id: PRESENT_DEF,
      inputs: [SOURCES],
      outputs: [PRESENT],
      run(ctx) {
        ctx.emit(PRESENT, ctx.key, true);
      },
    },
    {
      id: DEF,
      inputs: [SOURCES],
      reads: [PRESENT],
      outputs: [OUTPUTS, PROBLEMS],
      async run(ctx) {
        // the config is the site's task; which file it is, a dependency of every task
        let site: string | undefined;
        for (const c of ASTRO_CONFIGS)
          if ((await ctx.get(SOURCES, c)) !== undefined) {
            site = c;
            break;
          }
        if (ctx.key !== site) return;
        const isolated = !!isolate && (await isolate.isolated());
        if (!isolated && !projectCodeTrusted()) {
          reportProblems(ctx, DEF, [
            {
              builder: ID,
              path: site,
              severity: "error",
              message:
                "This host runs no project code: it gives no Worker Loader to build in, and in its own realm Astro's config and integrations would run with its authority. Its entry calls trustProjectCode() when every writer of its projects is trusted with that",
            },
          ]);
          return;
        }
        if (!isolated && !(await evaluates())) {
          reportProblems(ctx, DEF, [
            {
              builder: ID,
              path: site,
              severity: "error",
              message:
                "This host evaluates no code, as Astro's config needs, and gives no Worker Loader: build the site on a host with a Worker Loader, on Node, CellB or in a cross-origin isolated browser page",
            },
          ]);
          return;
        }
        const heard = new Set<string>();
        try {
          const files = reading(target.files, heard);
          const store =
            config.npm === false
              ? nodeModulesPackages()
              : chainPackages(nodeModulesPackages(), npmPackages());
          let built: { files: Map<string, Uint8Array>; routes: number };
          if (isolate && isolated) {
            // the project's node_modules too: its packages come from them first
            const ignored = await ignoreOf(target.files, target.outputPath);
            const project = await projectZip(files, (p) =>
              p.split("/").includes("node_modules")
                ? p.split("/").some((s) => s.startsWith("."))
                : ignored(p),
            );
            const answer = await isolate.build(project, config.npm !== false);
            if (!answer.ok) throw answer.error;
            built = { files: await unzip(answer.files), routes: answer.routes };
          } else
            built = await oneAtATime(async () =>
              buildAstroProject({
                files,
                esbuild: (await esbuild()) as never,
                transform: await astroCompilerFromRegistry(),
                packages: await projectPeers(store, files),
              }),
            );
          // the new site first (the old one keeps serving meanwhile), then what the last build
          // wrote and this one did not (only what a build wrote is ever removed)
          for (const [path, bytes] of built.files) await writeBytes(target.output, path, bytes);
          for (const dir of ["/server", "/client"])
            if (await target.output.exists(dir))
              for await (const e of target.output.list(dir, { recursive: true }))
                if (e.kind === "file" && !built.files.has(e.path))
                  await target.output.remove(e.path);
          ctx.emit(OUTPUTS, site, { routes: built.routes, files: built.files.size });
        } catch (e) {
          reportProblems(ctx, DEF, problemsOf(e, site));
        } finally {
          // what the build read (or looked for) is what this task depends on; and, as it finds
          // pages, components and public files by listing folders, which files there are: a file
          // added or removed builds the site again
          await ctx.list(PRESENT);
          for (const p of heard)
            if (p && !p.startsWith("node_modules/") && !p.startsWith("app/"))
              await ctx.get(SOURCES, p);
        }
      },
      async dispose(_key, outputs) {
        // the config is gone: so is the site
        if (!outputs.some((o) => o.collection === OUTPUTS)) return;
        for (const p of ["/wrangler.json", "/server", "/client"])
          await target.output.remove(p).catch(() => false);
      },
    },
  ];
}
