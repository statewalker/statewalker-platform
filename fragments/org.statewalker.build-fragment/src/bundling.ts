// One half of a fragment bundled into one module, in the fragment's server part, by
// webrun-bundler on esbuild-wasm, and a definition read without running it. What stays an import
// follows core.sdk's recipe (archive.ts): the platform's modules in the runtime and server halves,
// the page's in the client half; every other library is bundled in.

import type { ServerContext } from "@statewalker/core.sdk";
import {
  type HalfName,
  isHostSpecifier,
  isPageSpecifier,
  readFragmentFacts,
  unsharedImports,
} from "@statewalker/core.sdk/archive";
import type { Problem } from "@statewalker/fragment.build/api";
import { esbuild } from "@statewalker/fragment.build-bundle/esbuild";
import {
  type BundleOptions,
  bundle,
  chainPackages,
  nodeModulesPackages,
  npmPackages,
} from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import { type BuiltHalf, type FragmentBuildConfig, ID } from "./api.js";
import { runDefinition } from "./definition.js";
import platform from "./generated/platform.js";

type Plugin = NonNullable<NonNullable<BundleOptions["esbuildOptions"]>["plugins"]>[number];

/** esbuild's file ids (`webrun:~/src/a.ts`, `~/src/a.ts`): the project's `src/a.ts`. */
const projectPath = (file: string | undefined) =>
  (file ?? "").replace(/^webrun:/, "").replace(/^~\//, "");

interface EsbuildMessage {
  text: string;
  location?: { file?: string; line?: number; column?: number } | null;
}

const problemOf = (m: EsbuildMessage, severity: Problem["severity"]): Problem => ({
  builder: ID,
  path: projectPath(m.location?.file),
  ...(m.location?.line ? { line: m.location.line, column: (m.location.column ?? 0) + 1 } : {}),
  severity,
  message: m.text,
});

export const failure = (e: unknown, path: string): Problem[] => {
  const errors = (e as { errors?: EsbuildMessage[] }).errors;
  if (errors?.length) return errors.map((m) => problemOf(m, "error"));
  return [{ builder: ID, path, severity: "error", message: String((e as Error)?.message ?? e) }];
};

const BUILTIN = /^(node|cloudflare):/;

const REQUIRED = "page-module";
/** A CommonJS library's `require("react")` in a client half: a module has no `require`, so the
 * page's module is imported and handed over. */
const requiredFromPage: Plugin = {
  name: REQUIRED,
  setup(build) {
    build.onResolve({ filter: /^[^./]/ }, ({ path, kind, namespace }) => {
      if (namespace === REQUIRED) return { path, external: true };
      return kind === "require-call" && isPageSpecifier(path)
        ? { path, namespace: REQUIRED }
        : undefined;
    });
    build.onLoad({ filter: /.*/, namespace: REQUIRED }, ({ path }) => {
      const from = JSON.stringify(path);
      // read by name at run time: a page's module may have no default export
      return {
        contents: `import * as page from ${from};\nexport * from ${from};\nexport default Reflect.get(page, "default");\n`,
      };
    });
  },
};

/** The half `half` of the fragment in `files`, from `entry`: its module, none when it failed, and
 * esbuild's warnings or errors. */
export async function bundleHalf(
  files: FilesApi,
  half: HalfName,
  entry: string,
  config: FragmentBuildConfig,
): Promise<BuiltHalf> {
  const client = half === "client";
  try {
    const { code, metafile, warnings } = await bundle({
      esbuild: await esbuild(),
      files,
      root: "/",
      entry: `/${entry}`,
      outfile: `${half}.js`,
      packages:
        config.npm === false
          ? nodeModulesPackages()
          : chainPackages(nodeModulesPackages(), npmPackages()),
      // a pattern is asked by its `test` alone
      external: [
        BUILTIN,
        { test: client ? isPageSpecifier : isHostSpecifier } as unknown as RegExp,
      ],
      conditions: client ? ["browser"] : ["workerd", "worker"],
      platform: client ? "browser" : "neutral",
      define: { "process.env.NODE_ENV": '"production"' },
      minify: true,
      sourcemap: false,
      // libraries compare `constructor.name`, and errors show it; a page's stylesheets are its own
      esbuildOptions: {
        keepNames: true,
        jsx: "automatic",
        loader: { ".css": "empty" },
        plugins: client ? [requiredFromPage] : [],
      },
    });
    const kept = Object.values(metafile.outputs).flatMap((o) =>
      o.imports.filter((i) => i.external),
    );
    const imports = [
      ...new Set(kept.filter((i) => i.kind === "import-statement").map((i) => i.path)),
    ].sort();
    const optional = [...new Set(kept.map((i) => i.path))]
      .filter((path) => !imports.includes(path))
      .sort();
    const missing = unsharedImports(
      half,
      client ? imports : [...imports, ...optional],
      config.shared,
    );
    const problems = (warnings as EsbuildMessage[]).map((w) => problemOf(w, "warning"));
    if (missing.length)
      return {
        problems: [
          ...problems,
          ...missing.map((m) => ({
            builder: ID,
            path: entry,
            severity: "error" as const,
            message: `"${m}" is imported, which ${client ? "the page" : "this host"} does not share with installed fragments`,
          })),
        ],
      };
    return { module: { code, imports, optional }, problems };
  } catch (e) {
    return { problems: failure(e, entry) };
  }
}

/** What the archive repeats of the definition in `index` (`src/index.ts`) and `api`
 * (`src/api.ts`): their text compiled, and read. */
export async function factsOf(index: string, api: string | undefined) {
  const INDEX = "src/index.ts";
  try {
    const { transform } = await esbuild();
    const compiled = async (text: string) =>
      (
        await transform(text, {
          loader: "ts",
          minifyWhitespace: true,
          minifySyntax: true,
          legalComments: "none",
          charset: "utf8",
        })
      ).code;
    const facts = readFragmentFacts(await compiled(index), api && (await compiled(api)));
    return { facts, problems: [], versions: platform.versions };
  } catch (e) {
    // a syntax error in either: the runtime half's build says where
    const syntax = (e as { errors?: unknown[] }).errors?.length;
    return { problems: syntax ? [] : failure(e, INDEX) };
  }
}

/** What only running the definition in the built runtime half `code` says. */
export async function declaredBy(loader: ServerContext["loader"], code: string) {
  const INDEX = "src/index.ts";
  if (!loader)
    return {
      problems: [
        {
          builder: ID,
          path: INDEX,
          severity: "warning" as const,
          message:
            "This host can't run the definition apart (it has no Worker Loader): fragment.json does not say its commands, what it requires and its permissions",
        },
      ],
    };
  try {
    return { facts: await runDefinition(loader, code), problems: [] };
  } catch (e) {
    return {
      problems: failure(new Error(`The definition does not run: ${(e as Error).message}`), INDEX),
    };
  }
}
