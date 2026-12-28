// The Astro site's pipeline (statewalker/statewalker-root#859): one map builder over the sources
// whose only working task is the Astro config's. The fragment's server part builds the whole site
// (src/site.ts), reading the project through a FilesApi that records every path the build asked
// for; each is then read from the engine's sources, so those reads are the task's dependencies:
// editing a page or a component builds the site again, editing a file the build never read does
// not (built in an isolate, it reads every file). The output replaces what the last build wrote.
// A build that fails reports its problem (esbuild's errors at their file and line) and keeps the
// last good site. On a host with nowhere to build (`place`), the build is one problem at the
// config, and no project code runs.

import { type BuildTarget, PROBLEMS, type Problem, SOURCES } from "@statewalker/fragment.build/api";
import { reportProblems } from "@statewalker/fragment.build/builder";
import type { BuilderDef } from "@statewalker/webrun-builder";
import type { FilesApi } from "@statewalker/webrun-files";
import { ASTRO_CONFIGS, type AstroConfig, ID, type SiteBuild } from "./api.js";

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

/** Why a host builds no site. */
const NOWHERE = {
  untrusted:
    "This host runs no project code: it gives no Worker Loader to build in, and in its own realm Astro's config and integrations would run with its authority. Its entry calls trustProjectCode() when every writer of its projects is trusted with that",
  inert:
    "This host evaluates no code, as Astro's config needs, and gives no Worker Loader: build the site on a host with a Worker Loader, on Node, CellB or in a cross-origin isolated browser page",
};

/** The site's builders; `place` and `build`: where and how a site is built. */
export function pipeline(target: BuildTarget, { place, build }: SiteBuild): BuilderDef[] {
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
        const at = await place();
        if (at === "untrusted" || at === "inert") {
          reportProblems(ctx, DEF, [
            { builder: ID, path: site, severity: "error", message: NOWHERE[at] },
          ]);
          return;
        }
        const heard = new Set<string>();
        try {
          const built = await build(
            reading(target.files, heard),
            target.output,
            target.outputPath,
            config.npm !== false,
          );
          if (built.ok) ctx.emit(OUTPUTS, site, { routes: built.routes, files: built.files });
          else reportProblems(ctx, DEF, problemsOf(built.error, site));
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
