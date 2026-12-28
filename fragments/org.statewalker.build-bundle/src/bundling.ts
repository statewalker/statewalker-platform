// The entry bundled with all it imports, in the fragment's server part, by webrun-bundler on
// esbuild-wasm: it reads the project's files and writes the bundle and its source map to the
// output folder, both lent for the time of the call.

import type { Problem } from "@statewalker/fragment.build/api";
import { writeBytes } from "@statewalker/fragment.build/builder";
import {
  bundle,
  chainPackages,
  nodeModulesPackages,
  npmPackages,
} from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import { type BundleConfig, type Bundled, ID } from "./api.js";
import { esbuild } from "./esbuild.js";

/** esbuild's file ids (`webrun:~/src/a.ts`, `~/src/a.ts`): the project's `src/a.ts`. */
const projectPath = (file: string | undefined) => {
  const id = (file ?? "").replace(/^webrun:/, "");
  return id.startsWith("~/") ? id.slice(2) : id;
};

interface EsbuildMessage {
  text: string;
  location?: { file?: string; line?: number; column?: number } | null;
}

const problemOf = (m: EsbuildMessage, severity: Problem["severity"]): Problem => ({
  builder: ID,
  path: projectPath(m.location?.file),
  ...(m.location?.line ? { line: m.location.line } : {}),
  ...(m.location?.line ? { column: (m.location.column ?? 0) + 1 } : {}),
  severity,
  message: m.text,
});

/** Bundles `entry` of `files` into `out` of `output`: its size, none when it failed, and
 * esbuild's warnings or errors. */
export async function bundleEntry(
  files: FilesApi,
  output: FilesApi,
  entry: string,
  out: string,
  config: BundleConfig,
): Promise<Bundled> {
  try {
    const result = await bundle({
      esbuild: await esbuild(),
      files,
      root: "/",
      entry: `/${entry}`,
      outfile: out.split("/").pop() ?? out,
      packages: config.npm
        ? chainPackages(nodeModulesPackages(), npmPackages())
        : nodeModulesPackages(),
      external: config.external ?? ["cloudflare:*", "node:*"],
      conditions: config.conditions ?? ["workerd", "worker", "browser"],
      platform: config.platform ?? "neutral",
      ...(config.minify ? { minify: true } : {}),
    });
    await writeBytes(output, out, result.code);
    await writeBytes(output, `${out}.map`, JSON.stringify(result.map));
    const warnings = result.warnings as EsbuildMessage[];
    return { size: result.code.length, problems: warnings.map((w) => problemOf(w, "warning")) };
  } catch (e) {
    const errors = (e as { errors?: EsbuildMessage[] }).errors;
    if (errors?.length) return { problems: errors.map((m) => problemOf(m, "error")) };
    const message = String((e as Error)?.message ?? e);
    return { problems: [{ builder: ID, path: entry, severity: "error", message }] };
  }
}
