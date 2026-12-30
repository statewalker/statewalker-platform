// The client modules' pipeline (statewalker/statewalker-root#859): one map builder over the
// sources, one task per file, each reading only its own file, so an edit transforms that file
// alone. A module (TS, TSX, JSX, JS) is transformed by the fragment's server part
// (src/transform.ts), which holds the compiler; any other file is copied. A syntax error is the
// file's problem, and its last good output stays. Beside each module goes its source map.

import {
  type BuildTarget,
  insideProject,
  PROBLEMS,
  SOURCES,
} from "@statewalker/fragment.build/api";
import { concat, reportProblems, writeBytes } from "@statewalker/fragment.build/builder";
import type { BuilderDef } from "@statewalker/webrun-builder";
import { DEFAULT_CDN, MODULE_EXTENSIONS, type ModulesConfig, type Transform } from "./api.js";
import { sourceMap, withMap } from "./source-map.js";

const DEF = "module";
const OUTPUTS = "modules";

const isModule = (path: string) =>
  !path.endsWith(".d.ts") && MODULE_EXTENSIONS.some((e) => path.endsWith(e));

/** A module's output path: its own, with `.js`. */
export const outputPath = (path: string) =>
  isModule(path) ? path.replace(/\.(tsx?|mts|jsx|mjs|js)$/, ".js") : path;

/** The client modules' builder; `transform`: what transforms a module. */
export function pipeline(target: BuildTarget, transform: Transform): BuilderDef[] {
  const config = target.config as ModulesConfig;
  const options = {
    production: config.production === true,
    cdn: config.cdn === undefined ? DEFAULT_CDN : config.cdn,
  };
  // a build with a folder outside the project never starts, and says why
  const root = config.root === undefined ? "" : `${insideProject(config.root, "folder of pages")}/`;
  const outOf = (path: string) => outputPath(path.slice(root.length));
  /** How the module `out` names its source, when the pages have a folder of their own. */
  const namedFrom = (out: string, path: string) =>
    root
      ? `${"../".repeat(`${target.outputPath}/${out}`.split("/").length - 1)}${path}`
      : undefined;
  const mapped = config.sourcemap ?? !options.production;
  return [
    {
      id: DEF,
      inputs: [SOURCES],
      outputs: [OUTPUTS, PROBLEMS],
      async run(ctx) {
        const path = ctx.key;
        if (!path.startsWith(root)) return;
        await ctx.get(SOURCES, path);
        const chunks: Uint8Array[] = [];
        for await (const c of target.files.read(`/${path}`)) chunks.push(c);
        const bytes = concat(chunks);
        const out = outOf(path);
        if (!isModule(path)) {
          await writeBytes(target.output, out, bytes);
          ctx.emit(OUTPUTS, path, { out });
          return;
        }
        const source = new TextDecoder().decode(bytes);
        const { code, problem } = await transform(path, source, options);
        if (code === undefined) {
          reportProblems(ctx, DEF, problem ? [problem] : []);
          return;
        }
        const map = mapped ? sourceMap(path, source, code, namedFrom(out, path)) : undefined;
        // the map first: a module read as soon as it is written finds it
        if (map) await writeBytes(target.output, `${out}.map`, map);
        else await target.output.remove(`/${out}.map`).catch(() => false);
        await writeBytes(target.output, out, map ? withMap(out, code) : code);
        ctx.emit(OUTPUTS, path, { out });
      },
      async dispose(key, outputs) {
        if (!outputs.some((o) => o.collection === OUTPUTS)) return;
        for (const out of [outOf(key), `${outOf(key)}.map`])
          await target.output.remove(`/${out}`).catch(() => false);
      },
    },
  ];
}
