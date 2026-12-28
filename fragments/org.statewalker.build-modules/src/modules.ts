// The client modules' pipeline (statewalker/statewalker-root#859): one map builder over the
// sources, one task per file, each reading only its own file, so an edit transforms that file
// alone. A module (TS, TSX, JSX, JS) is transformed by the fragment's server part
// (src/transform.ts), which holds the compiler; any other file is copied. A syntax error is the
// file's problem, and its last good output stays.

import { type BuildTarget, PROBLEMS, SOURCES } from "@statewalker/fragment.build/api";
import { concat, reportProblems, writeBytes } from "@statewalker/fragment.build/builder";
import type { BuilderDef } from "@statewalker/webrun-builder";
import { DEFAULT_CDN, MODULE_EXTENSIONS, type ModulesConfig, type Transform } from "./api.js";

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
  return [
    {
      id: DEF,
      inputs: [SOURCES],
      outputs: [OUTPUTS, PROBLEMS],
      async run(ctx) {
        const path = ctx.key;
        await ctx.get(SOURCES, path);
        const chunks: Uint8Array[] = [];
        for await (const c of target.files.read(`/${path}`)) chunks.push(c);
        const bytes = concat(chunks);
        const out = outputPath(path);
        if (!isModule(path)) {
          await writeBytes(target.output, out, bytes);
          ctx.emit(OUTPUTS, path, { out });
          return;
        }
        const { code, problem } = await transform(path, new TextDecoder().decode(bytes), options);
        if (code === undefined) {
          reportProblems(ctx, DEF, problem ? [problem] : []);
          return;
        }
        await writeBytes(target.output, out, code);
        ctx.emit(OUTPUTS, path, { out });
      },
      async dispose(key, outputs) {
        if (!outputs.some((o) => o.collection === OUTPUTS)) return;
        await target.output.remove(`/${outputPath(key)}`).catch(() => false);
      },
    },
  ];
}
