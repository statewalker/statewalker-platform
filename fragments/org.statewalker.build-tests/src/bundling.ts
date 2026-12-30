// A test file bundled with what it imports into one module, by webrun-bundler on esbuild-wasm, in
// the fragment's server part. `vitest` is the one in the Worker it runs in (runner/run.ts), by the
// global object: a module of its own, made once.

import { esbuild } from "@statewalker/fragment.build-bundle/esbuild";
import {
  bundle,
  chainPackages,
  nodeModulesPackages,
  npmPackages,
} from "@statewalker/webrun-bundler";
import { type FilesApi, readText } from "@statewalker/webrun-files";
import type * as Esbuild from "esbuild-wasm";
import type { TestsConfig } from "./api.js";
import { MODULE } from "./places.js";
import { type Platform, TESTING, TESTING_WORKER } from "./platform.js";
import { API } from "./report.js";

/** What Vitest exports that a test file imports by name. */
const NAMES = [
  "test",
  "it",
  "describe",
  "suite",
  "expect",
  "vi",
  "vitest",
  "beforeEach",
  "afterEach",
  "beforeAll",
  "afterAll",
  "aroundEach",
  "aroundAll",
  "onTestFailed",
  "onTestFinished",
  "assert",
  "should",
  "chai",
  "expectTypeOf",
  "assertType",
  "inject",
];
const VITEST = [
  `const own = globalThis.${API};`,
  ...NAMES.map((name) => `export const ${name} = own.${name};`),
].join("\n");

/** Node's modules by their old names, as packages import them. */
const NODE =
  /^(assert|async_hooks|buffer|child_process|constants|crypto|diagnostics_channel|dns|events|fs|http|http2|https|module|net|os|path|perf_hooks|process|punycode|querystring|readline|stream|string_decoder|timers|tls|tty|url|util|v8|vm|worker_threads|zlib)(\/.*)?$/;

const ENTRY = "tests:entry";

/** The test application's module for the project's tests, over the platform's: `fragmentPackage`
 * gives the project's own package, whose halves are bundled with the test. */
async function testingModule(files: FilesApi): Promise<string> {
  const pkg = await readText(files, "/package.json");
  const { version, exports = {} } = (pkg ? JSON.parse(pkg) : {}) as {
    version?: string;
    exports?: Record<string, string | { source?: string; import?: string; default?: string }>;
  };
  const halves = [".", "./server"].flatMap((name) => {
    const entry = exports[name];
    const file =
      typeof entry === "string" ? entry : (entry?.source ?? entry?.import ?? entry?.default);
    return file ? [`${JSON.stringify(name)}: () => import(${JSON.stringify(HALF + file)})`] : [];
  });
  return `import { packageOf } from ${JSON.stringify(TESTING_WORKER)};
export * from ${JSON.stringify(TESTING_WORKER)};
const halves = { ${halves.join(", ")} };
export const fragmentPackage = packageOf({
  pkg: ${JSON.stringify({ version })},
  load: (entry) => halves[entry]?.(),
});
`;
}
const HALF = "tests:half:";

/** The entry module of the test file `path`: its `load()` runs the file. esbuild wraps what is
 * behind the `import()` in functions, so the file's modules run inside the call. */
function entryPlugin(path: string): Esbuild.Plugin {
  return {
    name: "tests-entry",
    setup(build) {
      build.onResolve({ filter: /^tests:entry$/ }, () => ({ path: ENTRY, namespace: "tests" }));
      build.onLoad({ filter: /.*/, namespace: "tests" }, () => ({
        contents: `export const load = () => import("tests:file");`,
      }));
      // the file as the bundler finds an entry of the project
      build.onResolve({ filter: /^tests:file$/ }, () =>
        build.resolve(path, { kind: "entry-point", resolveDir: "/" }),
      );
      build.onResolve({ filter: /^tests:half:/ }, ({ path: half }) =>
        build.resolve(half.slice(HALF.length).replace(/^\.?\//, ""), {
          kind: "entry-point",
          resolveDir: "/",
        }),
      );
    },
  };
}

/** Leaves the platform's modules as imports, and tells which ones there are. */
function platformPlugin(platform: Platform, used: Set<string>): Esbuild.Plugin {
  return {
    name: "tests-platform",
    setup(build) {
      build.onResolve({ filter: /^@statewalker\// }, ({ path }) => {
        if (path === TESTING || !platform.has(path)) return undefined;
        used.add(path);
        return { path, external: true };
      });
    },
  };
}

export interface TestBundle {
  code: string;
  /** The platform's modules it imports. */
  platform: string[];
  /** Its source map: `sources` as paths in the project, undefined for a package's. */
  map: { sources: (string | undefined)[]; mappings: string };
}

/** esbuild's file ids (`webrun:~/src/a.ts`, `~/src/a.ts`) as paths in the project; none for a
 * package's file, or one made here. */
export function projectPath(file: string | undefined): string | undefined {
  const path = /^(?:webrun:)?~\/(.+)$/.exec(file ?? "")?.[1];
  return path?.split("/").includes("node_modules") ? undefined : path;
}

/** The module `code` as a host prints it again that bundles what it runs (CellB on a server's process):
 * the source map to the module's own lines, and the line there of its first statement, `mark`. */
export async function printedAgain(code: string, mark: string) {
  const { transform } = await esbuild();
  const out = await transform(code, {
    format: "esm",
    platform: "neutral",
    target: "es2022",
    sourcemap: "external",
    sourcefile: MODULE,
    logLevel: "silent",
  });
  const { sources, mappings } = JSON.parse(out.map) as { sources: string[]; mappings: string };
  const first = out.code.split("\n").findIndex((line) => line.includes(mark)) + 1;
  return { map: { sources, mappings }, first };
}

/** The test file `path` as a module whose `load()` runs it. */
export async function bundleTest(
  files: FilesApi,
  path: string,
  config: TestsConfig,
  platform?: Platform,
): Promise<TestBundle> {
  const used = new Set<string>();
  const { code, map } = await bundle({
    esbuild: await esbuild(),
    files,
    root: "/",
    outfile: "test.js",
    entry: ENTRY,
    modules: {
      vitest: VITEST,
      ...(platform ? { [TESTING]: await testingModule(files) } : {}),
    },
    packages:
      config.npm === false
        ? nodeModulesPackages()
        : chainPackages(nodeModulesPackages(), npmPackages()),
    external: [/^(node|cloudflare):/, NODE],
    conditions: ["source", "workerd", "worker", "browser"],
    platform: "neutral",
    define: {
      "process.env.NODE_ENV": '"test"',
      // the test's place in the project, as `new URL("..", import.meta.url)` reads it
      "import.meta.url": JSON.stringify(`file:///${path.replace(/^\//, "")}`),
    },
    esbuildOptions: {
      jsx: "automatic",
      keepNames: true,
      loader: { ".css": "empty" },
      plugins: [entryPlugin(path), ...(platform ? [platformPlugin(platform, used)] : [])],
    },
  });
  const { sources, mappings } = map as { sources: string[]; mappings: string };
  return { code, platform: [...used], map: { sources: sources.map(projectPath), mappings } };
}
