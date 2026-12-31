// The scripts of a project bundled into one module, in the fragment's server part, by
// webrun-bundler on esbuild-wasm. Its entry is made here: `scripts`, by file, each a function that
// imports the file when it is first called. Packages come from the project's node_modules, else from
// the npm registry, in the versions its package.json asks for; the version chosen is kept (`pins`),
// so that a later build gives the same code.

import type { Problem } from "@statewalker/fragment.build/api";
import { readText } from "@statewalker/fragment.build/builder";
import { esbuild } from "@statewalker/fragment.build-bundle/esbuild";
import {
  bundle,
  chainPackages,
  type Importer,
  nodeModulesPackages,
  npmPackages,
  type PackageStore,
} from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import { ID } from "./api.js";
import { namesOf } from "./grant.js";
import { HARNESS_MODULE, SCRIPTS_MODULE, WHERE } from "./harness.js";
import type { Again } from "./trace.js";

/** The version of each package chosen, by `<name>@<range asked>`. */
export type Pins = Record<string, string>;

/** The entry's name among the project's files, one no source has: dot files are none. */
const ENTRY = "/.statewalker-scripts.js";

interface EsbuildMessage {
  text: string;
  location?: { file?: string; line?: number; column?: number } | null;
}

const problemOf = (m: EsbuildMessage, severity: Problem["severity"]): Problem => {
  const path = (m.location?.file ?? "").replace(/^webrun:/, "").replace(/^~\//, "");
  const own = path && `/${path}` !== ENTRY;
  return {
    builder: ID,
    path: own ? path : "",
    ...(own && m.location?.line
      ? { line: m.location.line, column: (m.location.column ?? 0) + 1 }
      : {}),
    severity,
    message: m.text,
  };
};

/** `files` with the entry beside them. */
function withEntry(files: FilesApi, entry: string): FilesApi {
  const bytes = new TextEncoder().encode(entry);
  const own: Partial<FilesApi> = {
    async *read(path, ...rest) {
      if (path === ENTRY) yield bytes;
      else yield* files.read(path, ...rest);
    },
    exists: async (path) => path === ENTRY || files.exists(path),
    stats: async (path) =>
      path === ENTRY ? { kind: "file", size: bytes.length, lastModified: 0 } : files.stats(path),
  };
  return new Proxy(files, {
    get(target, prop) {
      const value = Reflect.get(own, prop) ?? Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** The range an importer's package.json asks of `name`. */
const rangeIn = ({ mount: { manifest } }: Importer, name: string): string =>
  manifest?.dependencies?.[name] ??
  manifest?.peerDependencies?.[name] ??
  manifest?.optionalDependencies?.[name] ??
  manifest?.devDependencies?.[name] ??
  "";

/** Ranges and tags of the registry; an alias (`npm:…`), a folder or an address is none. */
const ofRegistry = (range: string) => !/[:/]/.test(range);

/** `store`, giving the versions `pins` holds, and noting in `used` those it gave. */
const pinned = (store: PackageStore, pins: Pins, used: Pins): PackageStore => ({
  async get(name, importer, range) {
    const asked = range ?? rangeIn(importer, name);
    if (!ofRegistry(asked)) return store.get(name, importer, range);
    const key = `${name}@${asked}`;
    const mount = await store.get(name, importer, pins[key] ?? range);
    const version = mount?.manifest?.version;
    if (version) used[key] = version;
    return mount;
  },
});

/** The names that each script's own files write, by script: the variables it may use, in capitals,
 * and with data sources the names of those. */
export type Words = Record<string, string[]>;

type Imports = Record<string, { imports: { path: string }[] }>;
const OWN = "webrun:~/";

/** Whether a file of esbuild's metafile is the project's own, not a package's. */
const isOwn = (path: string) => path.startsWith(OWN) && !path.includes("/node_modules/");

/** The imports of files closed to scripts, as they are when a script reads them (`namesOf`): what is
 * bundled, a script answers as it likes. */
function closedOf(inputs: Imports): Problem[] {
  return Object.entries(inputs).flatMap(([from, { imports }]) => {
    if (!isOwn(from) || from === `${OWN}${ENTRY.slice(1)}`) return [];
    return imports.flatMap(({ path }) => {
      if (!isOwn(path)) return [];
      try {
        namesOf(path.slice(OWN.length));
        return [];
      } catch (e) {
        const message = (e as Error).message;
        return [{ builder: ID, path: from.slice(OWN.length), severity: "error" as const, message }];
      }
    });
  });
}

/** What each script's own files are now, by script: another text, another code. */
export type Codes = Record<string, string>;

export const hashOf = async (text: string): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
    .slice(0, 6)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/** The words and the codes of `scripts`, whose files and imports are `inputs` (esbuild's metafile). */
async function readScripts(
  files: FilesApi,
  scripts: readonly string[],
  inputs: Imports,
  pins: Pins,
): Promise<{ words: Words; codes: Codes }> {
  const texts = new Map<string, Promise<string>>();
  const textOf = (path: string) => {
    const known =
      texts.get(path) ?? readText(files, `/${path.slice(OWN.length)}`).then((t) => t ?? "");
    texts.set(path, known);
    return known;
  };
  const words: Words = {};
  const codes: Codes = {};
  for (const script of scripts) {
    const reached = new Set([`${OWN}${script}`]);
    for (const path of reached)
      for (const { path: next } of inputs[path]?.imports ?? []) if (isOwn(next)) reached.add(next);
    const its = await Promise.all(
      [...reached].sort().map(async (path) => [path, await textOf(path)] as const),
    );
    // where its files say "sources", every name may be one's
    const names = its.some(([, t]) => /\bsources\b/.test(t))
      ? /\b[A-Za-z]\w*\b/g
      : /\b[A-Z][A-Z0-9_]*\b/g;
    words[script] = [...new Set(its.flatMap(([, t]) => t.match(names) ?? []))];
    codes[script] = await hashOf(JSON.stringify([its, Object.entries(pins).sort()]));
  }
  return { words, codes };
}

/** The loaded `code` (`located`) bundled again as CellB does on a server's process, where the code that
 * imports it and it become one module: what tells the places of its stacks (`traced`). Undefined when
 * it can't be. */
export async function bundledAgain(code: string): Promise<Again | undefined> {
  const { build } = await esbuild();
  const texts: Record<string, string> = {
    [HARNESS_MODULE]: `export const run = () => import("./${SCRIPTS_MODULE}");`,
    [SCRIPTS_MODULE]: code,
  };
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
          b.onResolve({ filter: /^(\.\/)?(harness|scripts)\.js$/ }, ({ path }) => ({
            path: path.replace("./", ""),
            namespace: "loaded",
          }));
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

export interface Bundled {
  /** The module and its source map (JSON); absent when it failed. */
  built?: { code: string; map: string; pins: Pins; words: Words; codes: Codes };
  problems: Problem[];
}

/** Bundles `scripts`, paths of the project whose files are `files`. */
export async function bundleScripts(
  files: FilesApi,
  scripts: readonly string[],
  pins: Pins,
): Promise<Bundled> {
  const entry = `export const scripts = {\n${scripts
    .map((path) => `  ${JSON.stringify(path)}: () => import(${JSON.stringify(`./${path}`)}),\n`)
    .join("")}};\n`;
  const used: Pins = {};
  let inputs: Imports = {};
  try {
    const { code, map, warnings } = await bundle({
      esbuild: await esbuild(),
      files: withEntry(files, entry),
      root: "/",
      entry: ENTRY,
      outfile: SCRIPTS_MODULE,
      packages: chainPackages(nodeModulesPackages(), pinned(npmPackages(), pins, used)),
      external: ["cloudflare:*", "node:*"],
      conditions: ["workerd", "worker", "browser"],
      platform: "neutral",
      define: { "process.env.NODE_ENV": '"production"' },
      // a stack names the functions as they are written
      esbuildOptions: {
        keepNames: true,
        jsx: "automatic",
        plugins: [
          {
            name: "inputs",
            setup(build) {
              build.initialOptions.metafile = true;
              build.onEnd((result) => {
                inputs = result.metafile?.inputs ?? {};
              });
            },
          },
        ],
      },
    });
    const closed = closedOf(inputs);
    if (closed.length) return { problems: closed };
    return {
      built: {
        code,
        map: JSON.stringify(map),
        pins: used,
        ...(await readScripts(files, scripts, inputs, used)),
      },
      problems: (warnings as EsbuildMessage[]).map((w) => problemOf(w, "warning")),
    };
  } catch (e) {
    const errors = (e as { errors?: EsbuildMessage[] }).errors;
    if (errors?.length) return { problems: errors.map((m) => problemOf(m, "error")) };
    const message = String((e as Error)?.message ?? e);
    return { problems: [{ builder: ID, path: "", severity: "error", message }] };
  }
}
