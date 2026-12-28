// A fragment built ALONE into an archive the hosts load at run time (statewalker/statewalker-root#979;
// ADR generic-fragment-do-and-run-time-loaded-code, points 5 and 8), and the host release's
// shared-modules map those archives import from. Started from the prototypes of
// statewalker/statewalker-platform#496 and #500 (experiments/dynamic-fragments/build-fragment.mjs and
// workerd/build-vendor.mjs).
//
// What an archive holds, until #965 decides the full layout and #963 the manifest: `fragment.json`
// (the id, the version, the package and one entry per half) and one ES module per half, named
// `<half>.<hash>.js`, the hash being the first 16 hex digits of the module's SHA-256:
//
//   runtime  src/index.ts, the fragment's definition: commands, views, adapters and its server part
//   server   src/server.ts built alone when the package has a `./server` entry (its export
//            `server`, paired with the runtime half by the loader); otherwise the runtime module
//            itself, whose definition carries the server part (`fragmentWorker(definition)`)
//   client   the definition's `client.source`, for the page, when it declares one
//
// Which bare imports stay imports: the platform's own modules (the `@statewalker/core.*` packages
// and the `/api` token modules of `system.*` and `fragment.*`) are the host's, one copy per host
// release, so the runtime half imports them and the shared-modules map must provide each one; an
// import of a platform module outside the map fails the build, naming it. Every other library is
// the fragment's own and is bundled into its archive, another fragment's other entries included
// (`fragment.git/project`: the map stays small, ADR point 8). The client half imports the
// page's shared modules (React, the core packages, the component library: page-modules.ts), one
// copy for the whole page, and bundles the rest.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire, isBuiltin as isNodeBuiltin } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type ArchiveHalf,
  type ArchiveManifest,
  checkWorkerCodeSize,
} from "@statewalker/core.host";
import type { AnyFragment } from "@statewalker/core.sdk";
import { rolldown } from "rolldown";
import { parseAst } from "rolldown/parseAst";
import { esmExternalRequirePlugin } from "rolldown/plugins";
import { isPageSpecifier, PAGE_SPECIFIERS } from "./page-modules.js";
import { stylesLeftOut } from "./styles.js";

// The archive's manifest is the store's (core.host archive-store.ts, statewalker-root#980)
export type { ArchiveHalf, ArchiveManifest } from "@statewalker/core.host";

/** The host release's shared modules, as a Worker Loader modules map named by specifier. */
export interface SharedModules {
  specifiers: string[];
  /** The map: every specifier is a module of its own name; their chunks under `@statewalker/_chunks/`. */
  modules: Record<string, string | { js: string }>;
  /** What each module of the map imports (other modules of the map, by their names). */
  imports: Record<string, string[]>;
  /** The map's content hash: which release built it. */
  hash: string;
  /** The map's size, in bytes of source. */
  bytes: number;
}

/** The core packages, the token modules (`/api`) of the platform's fragments, and the readers of
 * texts of `system.files`: the fragments that show a Markdown text or read a type of file need them
 * in the runtime, which has their parsers once. */
const PLATFORM = [
  /^@statewalker\/core\./,
  /^@statewalker\/(system|fragment)\.[^/]+\/api$/,
  /^@statewalker\/system\.files\/(content|embeds|embedded-calls)$/,
];

/** Whether `specifier` names a platform module, which the host provides (not the fragment): a core
 * package, a fragment's `/api`, or a reader of texts (`system.files/content`). Another fragment's
 * other entries (`fragment.git/project`) are library code, bundled into the archive that imports
 * them. */
export function isHostSpecifier(specifier: string): boolean {
  return PLATFORM.some((p) => p.test(specifier));
}

const hashOf = (code: string) => createHash("sha256").update(code).digest("hex").slice(0, 16);
const isBare = (id: string) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("\0");
/** Whether `id` is the runtime's own module (`node:*`, `cloudflare:*`, or a bare Node built-in such
 * as `child_process`): it stays an import, as the host's runtime provides it. */
export function isRuntimeBuiltin(id: string): boolean {
  return /^(node|cloudflare):/.test(id) || isNodeBuiltin(id);
}
const isBuiltin = isRuntimeBuiltin;
const CONDITIONS = ["workerd", "worker", "import", "module", "default"];

/** Archives are minified: a fragment's code has a limit (`WORKER_CODE_LIMIT`), and comments and long
 * local names are not worth it. Class names stay: libraries compare `constructor.name`
 * (`@statewalker/vcs-core`'s staging edits), and errors show them. */
const CLASS_NAMES = { function: false, class: true };
const MINIFY = { compress: { keepNames: CLASS_NAMES }, mangle: { keepNames: CLASS_NAMES } };

/** One entry bundled alone: its code and the bare imports it keeps. */
async function bundle(
  cwd: string,
  input: string,
  platform: "neutral" | "browser",
  external: (id: string) => boolean,
): Promise<{ code: string; imports: string[]; optional: string[] }> {
  const build = await rolldown({
    // paths in the output (region comments) are relative to the fragment's folder, so the hash
    // depends on the source, not on where the folder is
    cwd,
    input,
    platform,
    external,
    logLevel: "silent",
    // a bundled CommonJS library's `require("react")` becomes an import too
    plugins: [
      ...(platform === "browser"
        ? [esmExternalRequirePlugin({ external: [...PAGE_SPECIFIERS] })]
        : []),
      stylesLeftOut(),
    ],
    resolve:
      platform === "browser" ? {} : { conditionNames: CONDITIONS, mainFields: ["module", "main"] },
    transform: {
      jsx: { runtime: "automatic" },
      define: { "process.env.NODE_ENV": JSON.stringify("production") },
    },
  });
  try {
    const { output } = await build.generate({
      format: "esm",
      codeSplitting: false,
      minify: MINIFY,
    });
    const chunk = output.find((o) => o.type === "chunk");
    if (chunk?.type !== "chunk") throw new Error(`${input}: no module was built`);
    const all = [...new Set([...chunk.imports, ...chunk.dynamicImports])].sort();
    const statics = staticImportsOf(chunk.code);
    const imports = all.filter((id) => statics.has(id));
    return { code: chunk.code, imports, optional: all.filter((id) => !imports.includes(id)) };
  } finally {
    await build.close();
  }
}

/** The modules `code` imports statically: its top-level `import` and `export … from` declarations
 * (a dynamic `import()`, wherever it is, is not one). */
function staticImportsOf(code: string): Set<string> {
  const out = new Set<string>();
  for (const node of parseAst(code).body as { type: string; source?: { value?: unknown } | null }[])
    if (
      (node.type === "ImportDeclaration" ||
        node.type === "ExportNamedDeclaration" ||
        node.type === "ExportAllDeclaration") &&
      typeof node.source?.value === "string"
    )
      out.add(node.source.value);
  return out;
}

function write(
  dir: string,
  half: string,
  { code, imports, optional }: { code: string; imports: string[]; optional: string[] },
): ArchiveHalf {
  const hash = hashOf(code);
  const file = `${half}.${hash}.js`;
  writeFileSync(join(dir, file), code);
  return { file, hash, imports, ...(optional.length ? { optional } : {}) };
}

/**
 * Builds the fragment in `folder` (its `package.json` and `src/index.ts`) alone into an archive
 * in `out` (default `<folder>/dist/archive`). The definition is imported to read its id
 * and client, from a copy in `<folder>/dist`, where its platform modules resolve. `shared`: the specifiers the
 * host's shared-modules map provides. A fragment whose runtime and server code is over
 * `WORKER_CODE_LIMIT` fails.
 */
export async function buildFragmentArchive(
  folder: string,
  options: { shared: Iterable<string>; out?: string },
): Promise<{ manifest: ArchiveManifest; dir: string }> {
  const root = resolve(folder);
  const dir = resolve(options.out ?? join(root, "dist", "archive"));
  mkdirSync(dir, { recursive: true });
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    name: string;
    version?: string;
    exports?: Record<string, unknown>;
  };
  const shared = new Set(options.shared);

  // the runtime half and the server part: platform modules stay imports; the fragment's own
  // libraries are bundled
  const missing = new Set<string>();
  const external = (id: string) => {
    if (isBuiltin(id)) return true;
    if (!isBare(id) || !isHostSpecifier(id)) return false;
    if (!shared.has(id)) missing.add(id);
    return true;
  };
  const runtime = await bundle(root, join(root, "src", "index.ts"), "neutral", external);
  // a `./server` entry: the server part built alone (ADR fragment-declaration-api, amendment of
  // 2026-12-21); without one, the definition carries it
  const serverPart = pkg.exports?.["./server"]
    ? await bundle(root, join(root, "src", "server.ts"), "neutral", external)
    : undefined;
  if (missing.size)
    throw new Error(
      `${pkg.name}: imports ${[...missing].map((s) => `"${s}"`).join(", ")}, which the shared modules don't provide`,
    );
  const runtimeHalf = write(dir, "runtime", runtime);
  const files = { [runtimeHalf.file]: runtime.code };
  // read the definition from a copy inside the fragment's folder, where its imports resolve,
  // whatever `out` is
  const probe = join(root, "dist", `.archive-probe-${runtimeHalf.hash}.js`);
  mkdirSync(join(root, "dist"), { recursive: true });
  writeFileSync(probe, runtime.code);
  let definition: AnyFragment;
  try {
    definition = ((await import(pathToFileURL(probe).href)) as { default: AnyFragment }).default;
  } finally {
    rmSync(probe, { force: true });
  }
  if (!definition?.id) throw new Error(`${pkg.name}: src/index.ts exports no fragment definition`);
  // the id names the archive; a rebuilt definition must keep it
  const halves: ArchiveManifest["halves"] = { runtime: runtimeHalf };
  if (serverPart) {
    halves.server = write(dir, "server", serverPart);
    files[halves.server.file] = serverPart.code;
  } else if (definition.server) halves.server = runtimeHalf;
  if (definition.client) {
    const client = await bundle(
      root,
      join(root, "src", definition.client.source),
      "browser",
      isPageSpecifier,
    );
    halves.client = write(dir, "client", client);
  }
  const manifest: ArchiveManifest = {
    id: definition.id,
    // the version is the package's (amendment of 2026-12-21)
    version: pkg.version ?? "0.0.0",
    package: pkg.name,
    halves,
    // the bindings its facet's env may hold (statewalker/statewalker-root#981): the loader only
    ...(definition.bindings?.loader ? { bindings: { loader: true as const } } : {}),
  };
  // the store refuses a fragment over the limit: its author learns it here
  checkWorkerCodeSize({ manifest, files });
  writeFileSync(join(dir, "fragment.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return { manifest, dir };
}

/**
 * The host release's shared-modules map for `specifiers`, each resolved from `from` (a folder
 * whose `node_modules` has it, or one per specifier): one module per specifier, named by it, so that an archive at the
 * root of a Worker Loader's modules map imports each by its bare name (workerd resolves a bare
 * import against the importing module's folder), and their shared chunks under
 * `@statewalker/_chunks/`. Built once per host release, never per fragment.
 */
export async function buildSharedModules(
  specifiers: Iterable<string>,
  options: {
    from: string | ((specifier: string) => string);
    /** More modules of the map, by their names: each one's file (a release's catalog). */
    entries?: Record<string, string>;
  },
): Promise<SharedModules> {
  const list = [...new Set(specifiers)].sort();
  const from = options.from;
  const folderOf = typeof from === "string" ? () => from : from;
  const input = {
    ...Object.fromEntries(
      list.map((s) => [s, createRequire(join(resolve(folderOf(s)), "package.json")).resolve(s)]),
    ),
    ...options.entries,
  };
  const build = await rolldown({
    input,
    platform: "neutral",
    logLevel: "silent",
    external: isBuiltin,
    resolve: { conditionNames: CONDITIONS, mainFields: ["module", "main"] },
  });
  const modules: SharedModules["modules"] = {};
  const imports: SharedModules["imports"] = {};
  try {
    const { output } = await build.generate({
      format: "esm",
      entryFileNames: "[name].js",
      chunkFileNames: "@statewalker/_chunks/[name]-[hash].js",
    });
    for (const chunk of output) {
      if (chunk.type !== "chunk") continue;
      modules[chunk.fileName] = chunk.code;
      imports[chunk.fileName] = [...chunk.imports, ...chunk.dynamicImports].filter(
        (i) => !isBuiltin(i),
      );
      // an entry is also named by its bare specifier, re-exporting its file: one instance serves both
      if (chunk.isEntry) {
        const base = `./${chunk.fileName.split("/").pop()}`;
        const named = chunk.exports.filter((e) => e !== "default");
        modules[chunk.name] = {
          js: [
            named.length ? `export { ${named.join(", ")} } from "${base}";` : "",
            chunk.exports.includes("default") ? `export { default } from "${base}";` : "",
          ].join("\n"),
        };
        imports[chunk.name] = [chunk.fileName];
      }
    }
  } finally {
    await build.close();
  }
  const text = (m: string | { js: string }) => (typeof m === "string" ? m : m.js);
  const all = Object.keys(modules)
    .sort()
    .map((k) => `${k}\n${text(modules[k] as string | { js: string })}`)
    .join("\n");
  return {
    specifiers: list,
    modules,
    imports,
    hash: hashOf(all),
    bytes: Object.values(modules).reduce((n, m) => n + text(m).length, 0),
  };
}

/**
 * The part of `shared` that the modules `specifiers` reach: the modules map to give ONE code id
 * (a fragment's dynamic worker). On workerd every module a dynamic worker is given costs memory per
 * code id, imported or not (measured on #979: 250 KiB more of map, about 0.9 MB more per code), so
 * a host gives each code id only what its archive's and its main's imports reach.
 */
export function modulesFor(
  shared: SharedModules,
  specifiers: Iterable<string>,
): SharedModules["modules"] {
  const out: SharedModules["modules"] = {};
  const todo = [...specifiers];
  for (const s of todo)
    if (!shared.modules[s])
      throw new Error(`"${s}" is not in the shared modules (release ${shared.hash})`);
  while (todo.length) {
    const name = todo.pop() as string;
    if (out[name]) continue;
    const module = shared.modules[name];
    if (!module) continue;
    out[name] = module;
    todo.push(...(shared.imports[name] ?? []));
  }
  return out;
}

/** The platform modules the runtime half of the fragment in `folder` imports. */
export async function hostImportsOf(folder: string): Promise<string[]> {
  const root = resolve(folder);
  const { imports, optional } = await bundle(
    root,
    join(root, "src", "index.ts"),
    "neutral",
    (id) => isBuiltin(id) || (isBare(id) && isHostSpecifier(id)),
  );
  // one reached by `import()` must be in the map too
  return [...imports, ...optional].filter(isHostSpecifier);
}

/** What `buildRepositoryArchives` built: the shared map and each fragment's archive or error. */
export interface RepositoryArchives {
  shared: SharedModules;
  archives: { folder: string; manifest: ArchiveManifest; dir: string }[];
  failures: { folder: string; error: string }[];
}

/**
 * Every fragment folder of `folders` built alone into its archive (in its own `dist/archive`, or
 * where `out` says), against one shared-modules map: the platform modules those fragments import, each resolved
 * from a fragment that imports it. A fragment that
 * fails is listed in `failures`, not thrown, so one run reports them all.
 */
export async function buildRepositoryArchives(
  folders: readonly string[],
  options: { out?: (folder: string) => string } = {},
): Promise<RepositoryArchives> {
  const failures: RepositoryArchives["failures"] = [];
  // each specifier, and the first fragment that imports it (its node_modules has it)
  const importer = new Map<string, string>();
  for (const folder of folders) {
    try {
      for (const s of await hostImportsOf(folder)) if (!importer.has(s)) importer.set(s, folder);
    } catch (e) {
      failures.push({ folder, error: String((e as Error)?.message ?? e).split("\n")[0] ?? "" });
    }
  }
  const specifiers = new Set(importer.keys());
  const shared = await buildSharedModules(specifiers, {
    from: (s) => importer.get(s) as string,
  });
  const archives: RepositoryArchives["archives"] = [];
  for (const folder of folders) {
    if (failures.some((f) => f.folder === folder)) continue;
    try {
      const out = options.out?.(folder);
      archives.push({
        folder,
        ...(await buildFragmentArchive(folder, { shared: specifiers, ...(out ? { out } : {}) })),
      });
    } catch (e) {
      failures.push({ folder, error: String((e as Error)?.message ?? e).split("\n")[0] ?? "" });
    }
  }
  return { shared, archives, failures };
}

/** The platform modules every host release's runtime map provides: the runtime core and the
 * core.sdk's entries, which a fragment's runtime half imports. */
export const RELEASE_SPECIFIERS = [
  "@statewalker/core.host.workerd/worker",
  "@statewalker/core.sdk",
  "@statewalker/core.sdk/a2ui",
  "@statewalker/core.sdk/access",
  "@statewalker/core.sdk/client",
  "@statewalker/core.sdk/schema",
  "@statewalker/core.sdk/views",
];

/** The name of a release's compiled-in catalog in its map. */
const RELEASE_CATALOG = "@statewalker/_release/catalog";

/**
 * The host release's runtime modules (core.host.workerd `RuntimeRelease`, statewalker/statewalker-root#982):
 * the map an app runtime's supervisor gives the runtime's code, one per repository version. It
 * holds the runtime core, the platform modules of `specifiers` (`RELEASE_SPECIFIERS` and any
 * other a fragment of the store imports, such as a fragment's `/api`), resolved from `from`, and
 * the compiled-in catalog: the module `catalog`, whose default export is the `Catalog`. Built
 * once per host release; an archive built against `specifiers` (`buildFragmentArchive`) loads
 * into it.
 */
export async function buildRuntimeRelease(options: {
  catalog: string;
  from: string;
  specifiers?: Iterable<string>;
}): Promise<{ modules: SharedModules["modules"]; catalog: string; hash: string }> {
  const specifiers = new Set([...RELEASE_SPECIFIERS, ...(options.specifiers ?? [])]);
  const shared = await buildSharedModules(specifiers, {
    from: options.from,
    entries: { [RELEASE_CATALOG]: resolve(options.catalog) },
  });
  return { modules: shared.modules, catalog: RELEASE_CATALOG, hash: shared.hash };
}
