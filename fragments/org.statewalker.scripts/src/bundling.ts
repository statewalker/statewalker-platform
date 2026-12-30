// The scripts of a project bundled into one module, in the fragment's server part, by
// webrun-bundler on esbuild-wasm. Its entry is made here: `scripts`, by file, each a function that
// imports the file when it is first called. Packages come from the project's node_modules, else from
// the npm registry, in the versions its package.json asks for; the version chosen is kept (`pins`),
// so that a later build gives the same code.

import type { Problem } from "@statewalker/fragment.build/api";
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
import { SCRIPTS_MODULE } from "./harness.js";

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

export interface Bundled {
  /** The module and its source map (JSON); absent when it failed. */
  built?: { code: string; map: string; pins: Pins };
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
      esbuildOptions: { keepNames: true, jsx: "automatic" },
    });
    return {
      built: { code, map: JSON.stringify(map), pins: used },
      problems: (warnings as EsbuildMessage[]).map((w) => problemOf(w, "warning")),
    };
  } catch (e) {
    const errors = (e as { errors?: EsbuildMessage[] }).errors;
    if (errors?.length) return { problems: errors.map((m) => problemOf(m, "error")) };
    const message = String((e as Error)?.message ?? e);
    return { problems: [{ builder: ID, path: "", severity: "error", message }] };
  }
}
