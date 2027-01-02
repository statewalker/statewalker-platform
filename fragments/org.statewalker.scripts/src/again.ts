// Loaded modules bundled once more, as CellB does on a server's process, where the code that imports a
// module and the module become one: what tells the places of its stacks (`traced`).

import { esbuild } from "@statewalker/fragment.build-bundle/esbuild";
import { HARNESS_MODULE, SCRIPTS_MODULE, WHERE } from "./harness.js";
import type { Again } from "./trace.js";

export { WHERE };

/** The bundle of `modules`, by their names, whose `main` is imported in a call: each has its functions
 * before the rest. One of them tells its places (`WHERE`), as `located` has it told. Undefined when it
 * can't be bundled. */
export async function modulesAgain(
  modules: Record<string, string>,
  main: string,
): Promise<Again | undefined> {
  const texts: Record<string, string> = {
    [HARNESS_MODULE]: `export const run = () => import("./${main}");`,
    ...modules,
  };
  const { build } = await esbuild();
  const { outputFiles = [] } = await build({
    entryPoints: [HARNESS_MODULE],
    bundle: true,
    write: false,
    outfile: "out.js",
    format: "esm",
    platform: "neutral",
    target: "es2022",
    sourcemap: "external",
    logLevel: "silent",
    external: ["cloudflare:*", "node:*"],
    plugins: [
      {
        name: "loaded",
        setup(b) {
          b.onResolve({ filter: /.*/ }, ({ path }) => {
            const name = path.replace("./", "");
            return name in texts ? { path: name, namespace: "loaded" } : undefined;
          });
          b.onLoad({ filter: /.*/, namespace: "loaded" }, ({ path }) => ({
            contents: texts[path] ?? "",
            loader: "js",
          }));
        },
      },
    ],
  });
  const text = (map: boolean) => outputFiles.find((f) => f.path.endsWith(".map") === map)?.text;
  const lines = text(false)?.split("\n") ?? [];
  const functions = lines.findIndex((l) => l.includes(`function ${WHERE}`)) + 2;
  const end = lines.findIndex((l) => l.includes(`stack: ${WHERE}()`)) + 1;
  const map = text(true);
  return functions > 1 && end > functions && map ? { map, functions, end } : undefined;
}

/** The scripts' loaded `code` (`located`). */
export const bundledAgain = (code: string) =>
  modulesAgain({ [SCRIPTS_MODULE]: code }, SCRIPTS_MODULE);
