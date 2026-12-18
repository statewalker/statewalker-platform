// The Astro site's pipeline (statewalker/statewalker-root#859): one map builder over the sources
// whose only working task is the Astro config's. It builds the whole site with cellb.dev's
// astro-builder (vendored), reading the project through a FilesApi that records every path the
// build asked for; each is then read from the engine's sources, so those reads are the task's
// dependencies: editing a page or a component builds the site again, editing a file the build
// never read does not. The output replaces what the last build wrote. A build that fails reports
// its problem (esbuild's errors at their file and line) and keeps the last good site.
//
// Where it runs: the config is bundled and evaluated (a `data:` import) and Astro's compiler
// needs a shared WebAssembly memory. Node, CellB and a cross-origin isolated browser page allow
// both; workerd and Cloudflare evaluate no code, and a page that is not isolated shares no memory:
// there the build says so, as the project's problem.

import { type BuildTarget, PROBLEMS, type Problem, SOURCES } from "@statewalker/fragment.build/api";
import { reportProblems, writeBytes } from "@statewalker/fragment.build/builder";
import { esbuild } from "@statewalker/fragment.build-bundle/esbuild";
import type { BuilderDef } from "@statewalker/webrun-builder";
import { chainPackages, nodeModulesPackages, npmPackages } from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import { ASTRO_CONFIGS, type AstroConfig, ID } from "./api.js";
import { astroCompilerFromRegistry } from "./vendor/astro-builder/compiler.js";
import { buildAstroProject } from "./vendor/astro-builder/project.js";
import { projectPeers } from "./vendor/platform-core/peers.js";

const DEF = "astro";
const OUTPUTS = "sites";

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

export function pipeline(target: BuildTarget): BuilderDef[] {
  const config = target.config as AstroConfig;
  return [
    {
      id: DEF,
      inputs: [SOURCES],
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
        if (!(await evaluates())) {
          reportProblems(ctx, DEF, [
            {
              builder: ID,
              path: site,
              severity: "error",
              message:
                "This host evaluates no code, as Astro's config needs: build the site on Node, CellB or in a cross-origin isolated browser page",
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
          const built = await buildAstroProject({
            files,
            esbuild: (await esbuild()) as never,
            transform: await astroCompilerFromRegistry(),
            packages: await projectPeers(store, files),
          });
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
          // what the build read (or looked for) is what this task depends on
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
