// A fragment built ALONE into an archive the hosts load at run time (statewalker/statewalker-root#979;
// ADR generic-fragment-do-and-run-time-loaded-code, points 5 and 8), and the host release's
// shared-modules map those archives import from. Started from the prototypes of
// statewalker/statewalker-platform#496 and #500 (experiments/dynamic-fragments/build-fragment.mjs and
// workerd/build-vendor.mjs).
//
// An archive is a folder: `fragment.json`, the manifest (core.sdk manifest.ts), and the files it
// lists, whose names never change, so that git keeps a release as its difference from the last one:
//
//   runtime.js  src/index.ts, the fragment's definition: commands, views, adapters and its server part
//   server.js   src/server.ts built alone when the package has a `./server` entry (its export
//               `server`, paired with the runtime half by the loader); otherwise the runtime module
//               itself, whose definition carries the server part (`fragmentWorker(definition)`)
//   client.js   the definition's `client.source`, for the page, when it declares one
//   client.css  the styles of that client half (core.sdk styles.ts)
//
// Which bare imports stay imports: the platform's own modules (the `@statewalker/core.*` packages
// and the `/api` token modules of the system fragments) are the host's, one copy per host release,
// so the runtime half imports them and the shared-modules map must provide each one; an import of a
// platform module outside the map fails the build, naming it. Every other library is the fragment's
// own and is packed into its archive, another fragment's `/api` included, so a host may lack that
// fragment. The client half imports the page's shared modules (React, the core packages, the
// component library: page-modules.ts), one copy for the whole page, and packs the rest.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire, isBuiltin as isNodeBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { type AnyFragment, type ServerMethods, serverWorkflowsOf } from "@statewalker/core.sdk";
import {
  archiveFile,
  archiveFiles,
  archiveOf,
  type BuiltArchive,
  type BuiltModule,
  COMPONENTS_PACKAGE,
  checkCodeSize,
  checkFiles,
  checkRelease,
  classCandidates,
  clientStyles,
  definitionFacts,
  type FileRole,
  type FragmentManifest,
  type FragmentPackage,
  fragmentManifest,
  halfEntries,
  isHostSpecifier,
  type ManifestFile,
  manifestText,
  ownStyles,
  type StyleSources,
  unsharedImports,
  unversionedDependencies,
} from "@statewalker/core.sdk/archive";
import { type Plugin, rolldown } from "rolldown";
import { parseAst } from "rolldown/parseAst";
import { esmExternalRequirePlugin } from "rolldown/plugins";
import { isPageSpecifier, PAGE_SPECIFIERS } from "./page-modules.js";
import { stylesLeftOut } from "./styles.js";

// What an archive is, and the recipe: core.sdk's archive.ts, which the platform's own builder follows too
export {
  type ArchiveHalf,
  type ArchiveManifest,
  archiveOf,
  type FragmentManifest,
  isHostSpecifier,
} from "@statewalker/core.sdk/archive";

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

const hashOf = (code: string) => createHash("sha256").update(code).digest("hex").slice(0, 16);
const isBare = (id: string) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("\0");
/** Whether `id` is the runtime's own module (`node:*`, `cloudflare:*`, or a bare Node built-in such
 * as `child_process`): it stays an import, as the host's runtime provides it. */
export function isRuntimeBuiltin(id: string): boolean {
  return /^(node|cloudflare):/.test(id) || isNodeBuiltin(id);
}
const isBuiltin = isRuntimeBuiltin;
const CONDITIONS = ["workerd", "worker", "import", "module", "default"];

/** Archives are minified: a fragment's code has a limit (`RUNTIME_CODE_LIMIT`, `SERVER_CODE_LIMIT`), and comments and long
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
): Promise<BuiltModule> {
  const build = await rolldown({
    // paths in the output (region comments) are relative to the fragment's folder, so the hash
    // depends on the source, not on where the folder is
    cwd,
    input,
    platform,
    // the page's modules are the plugin's: it leaves alone what is external already
    external:
      platform === "browser"
        ? (id) => external(id) && !(PAGE_SPECIFIERS as readonly string[]).includes(id)
        : external,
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

/** The platform's texts that the styles of a client half are made with: this builder reads them, and
 * the platform's own carries them. */
export function styleTexts(): Omit<StyleSources, "compile"> {
  const from = createRequire(import.meta.url);
  const read = (specifier: string) => readFileSync(from.resolve(specifier), "utf8");
  // the package carries its sources, its theme beside them
  const components = dirname(from.resolve(`${COMPONENTS_PACKAGE}/theme.css`));
  return {
    theme: read("tailwindcss/theme.css"),
    tokens: read(`${COMPONENTS_PACKAGE}/theme.css`),
    components: classCandidates(
      (readdirSync(components, { recursive: true }) as string[])
        .filter((f) => /\.tsx?$/.test(f))
        .sort()
        .map((f) => readFileSync(join(components, f), "utf8"))
        .join("\n"),
    ),
  };
}

let styleSources: Promise<StyleSources> | undefined;
const readStyleSources = async (): Promise<StyleSources> => ({
  compile: (await import("tailwindcss")).compile,
  ...styleTexts(),
});

/** Reads a stylesheet that the package in `root` imports: a file, or a package's. */
const loadStylesheet = (root: string) => async (id: string, base: string) => {
  const folder = base.startsWith(root) ? base : root;
  const path = /^[./]/.test(id)
    ? resolve(folder, id)
    : createRequire(join(folder, "_.js")).resolve(id);
  return { path, base: dirname(path), content: readFileSync(path, "utf8") };
};

/** The version of each dependency whose range is not in package.json (`workspace:^`), as installed. */
function installedVersions(root: string, pkg: FragmentPackage): Record<string, string> {
  return Object.fromEntries(
    unversionedDependencies(pkg).flatMap((name) => {
      const file = join(root, "node_modules", name, "package.json");
      return existsSync(file) ? [[name, JSON.parse(readFileSync(file, "utf8")).version]] : [];
    }),
  );
}

/** Where a release of the package in `root` comes from: its repository, and the commit checked out,
 * which must hold all of it. */
function sourceOf(root: string, pkg: FragmentPackage & { repository?: string | { url?: string } }) {
  const url = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
  if (!url) throw new Error(`${pkg.name}: a release needs the repository in package.json`);
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  const changed = git("status", "--porcelain", "--", ".", ":(exclude)dist");
  if (changed)
    throw new Error(`${pkg.name}: a release is built from a commit, and these differ:\n${changed}`);
  return { repository: url.replace(/^git\+/, ""), commit: git("rev-parse", "HEAD") };
}

/**
 * Builds the fragment in `folder` (its `package.json` and `src/index.ts`) alone into an archive
 * in `out` (default `<folder>/dist/archive`). The definition is imported to read what it declares,
 * from a copy in `<folder>/dist`, where its platform modules resolve. `shared`: the specifiers the
 * host's shared-modules map provides; without it, every platform module is taken as provided. A half
 * over its limit (`RUNTIME_CODE_LIMIT`, `SERVER_CODE_LIMIT`) fails. `release`: the archive names the
 * commit it was built from, and fails when it can't be a release (version `0.0.0`, files not
 * committed); without it, it is for development.
 */
export async function buildFragmentArchive(
  folder: string,
  options: { shared?: Iterable<string>; out?: string; release?: boolean } = {},
): Promise<{ manifest: FragmentManifest; dir: string }> {
  const root = resolve(folder);
  const dir = resolve(options.out ?? join(root, "dist", "archive"));
  mkdirSync(dir, { recursive: true });
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as FragmentPackage;
  const source = options.release ? sourceOf(root, pkg) : undefined;

  // the runtime half and the server part: platform modules stay imports; the fragment's own
  // libraries are bundled
  const external = (id: string) => isBuiltin(id) || (isBare(id) && isHostSpecifier(id));
  const { runtime: entry, server: serverEntry } = halfEntries(pkg, {});
  const runtime = await bundle(root, join(root, entry), "neutral", external);
  // a `./server` entry: the server part built alone (ADR fragment-declaration-api, amendment of
  // 2026-12-21); without one, the definition carries it
  const server = serverEntry
    ? await bundle(root, join(root, serverEntry), "neutral", external)
    : undefined;
  const kept = [runtime, server].flatMap((m) => (m ? [...m.imports, ...m.optional] : []));
  refuseUnshared(pkg.name, "the shared modules", unsharedImports("runtime", kept, options.shared));

  const facts = definitionFacts(await definitionOf(root, pkg.name, runtime.code));
  const clientEntry = halfEntries(pkg, facts).client;
  const client = clientEntry
    ? await bundle(root, join(root, clientEntry), "browser", isPageSpecifier)
    : undefined;
  if (client) refuseUnshared(pkg.name, "the page", unsharedImports("client", client.imports));
  styleSources ??= readStyleSources();
  const styles =
    client &&
    (await clientStyles(await styleSources, {
      id: facts.id,
      client,
      own: ownStyles(pkg.exports),
      load: loadStylesheet(root),
    }));

  const files: Record<string, string> = {};
  const listed: Partial<Record<FileRole, ManifestFile>> = {};
  for (const [role, built] of Object.entries({ runtime, server, client, styles })) {
    if (!built) continue;
    const file = await archiveFile(role as FileRole, built);
    listed[role as FileRole] = file;
    files[file.file] = built.code;
  }
  const manifest = fragmentManifest({
    pkg,
    facts,
    files: archiveFiles(facts, listed),
    versions: installedVersions(root, pkg),
    source,
  });
  if (options.release) checkRelease(manifest);
  // the store refuses a fragment over the limit, or a manifest that is not valid: its author
  // learns it here
  checkCodeSize({ manifest: archiveOf(manifest), files });
  // the files of an earlier build that this one does not have
  for (const name of readdirSync(dir))
    if (/^(runtime|server|client)(\.[0-9a-f]{16})?\.(js|css)$/.test(name) && !files[name])
      rmSync(join(dir, name));
  for (const [file, code] of Object.entries(files)) writeFileSync(join(dir, file), code);
  writeFileSync(join(dir, "fragment.json"), manifestText(manifest));
  return { manifest, dir };
}

function refuseUnshared(name: string, by: string, missing: string[]) {
  if (missing.length)
    throw new Error(
      `${name}: imports ${missing.map((s) => `"${s}"`).join(", ")}, which ${by} ${by.endsWith("s") ? "don't" : "doesn't"} provide`,
    );
}

/** The definition that the runtime half `code` exports, imported from a copy inside the fragment's
 * folder, where its imports resolve, wherever the archive goes. */
async function definitionOf(root: string, name: string, code: string): Promise<AnyFragment> {
  const probe = join(root, "dist", `.archive-probe-${hashOf(code)}.js`);
  mkdirSync(join(root, "dist"), { recursive: true });
  writeFileSync(probe, code);
  try {
    const { default: definition } = (await import(pathToFileURL(probe).href)) as {
      default?: AnyFragment;
    };
    if (!definition?.id) throw new Error(`${name}: src/index.ts exports no fragment definition`);
    return definition;
  } finally {
    rmSync(probe, { force: true });
  }
}

/** An archive read from its folder `dir`, as a store takes it. */
export function readArchive(dir: string): BuiltArchive {
  const manifest = JSON.parse(readFileSync(join(dir, "fragment.json"), "utf8")) as FragmentManifest;
  const names = new Set(manifest.files.map((f) => f.file));
  return {
    manifest,
    files: Object.fromEntries([...names].map((f) => [f, readFileSync(join(dir, f), "utf8")])),
  };
}

/**
 * The release check: the archive in `dir` is what the fragment in `folder` gives, built again from
 * the commit its manifest names, which must be checked out there. Throws, naming the fields of
 * `fragment.json` that differ from the source, the files that differ from their hashes, or why it
 * can't be a release.
 */
export async function checkFragmentRelease(folder: string, dir: string): Promise<FragmentManifest> {
  const { manifest, files } = readArchive(dir);
  checkRelease(manifest);
  await checkFiles(archiveOf(manifest), files);
  const out = mkdtempSync(join(tmpdir(), "fragment-release-"));
  try {
    const { manifest: built } = await buildFragmentArchive(folder, { out, release: true });
    const differences = differ(manifest, built);
    if (differences.length)
      throw new Error(
        `${manifest.id}: fragment.json differs from what its source gives, at ${differences.join(", ")}`,
      );
    return manifest;
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/** Where two JSON values differ, as paths (`commands[2].access`). */
function differ(a: unknown, b: unknown, at = ""): string[] {
  if (a === b) return [];
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return [at];
  if (Array.isArray(a) !== Array.isArray(b)) return [at];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((key) =>
    differ(
      (a as Record<string, unknown>)[key],
      (b as Record<string, unknown>)[key],
      Array.isArray(a) ? `${at}[${key}]` : at ? `${at}.${key}` : key,
    ),
  );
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
    plugins?: Plugin[];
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
    plugins: options.plugins,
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

/** The platform modules the runtime half and the server part of the fragment in `folder` import. */
export async function hostImportsOf(folder: string): Promise<string[]> {
  const root = resolve(folder);
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as FragmentPackage;
  const { runtime, server } = halfEntries(pkg, {});
  const halves = await Promise.all(
    [runtime, server].map((entry) =>
      entry
        ? bundle(
            root,
            join(root, entry),
            "neutral",
            (id) => isBuiltin(id) || (isBare(id) && isHostSpecifier(id)),
          )
        : undefined,
    ),
  );
  // one reached by `import()` must be in the map too
  const kept = halves.flatMap((h) => (h ? [...h.imports, ...h.optional] : []));
  return [...new Set(kept.filter(isHostSpecifier))];
}

/** What `buildRepositoryArchives` built: the shared map and each fragment's archive or error. */
export interface RepositoryArchives {
  shared: SharedModules;
  archives: { folder: string; manifest: FragmentManifest; dir: string }[];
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

/** Makes the module `into` import `code`, the module `file` in one piece, before anything else. */
const importedFirst = (file: string, code: string, into: string): Plugin => ({
  name: "imported-first",
  // imported for what it does, whatever its package says of its modules
  resolveId: (source) => (source === file ? { id: file, moduleSideEffects: true } : null),
  load: (id) => (id === file ? { code, moduleType: "js" } : null),
  transform: (code, id) =>
    id === into ? { code: `import ${JSON.stringify(file)};${code}`, map: null } : null,
});

/** The module `file` with all it imports but the platform's own modules, in one piece: a package that
 * loads its parts with `import()` (the AWS SDK) else makes chunks that import each other, which a
 * browser's Worker Loader, with a Blob URL for each module, can't load. Packages give their build for
 * browsers, as to the application's Worker: the one for Node imports modules that a browser lacks
 * (`node:stream`). */
async function inOnePiece(file: string): Promise<string> {
  const build = await rolldown({
    input: file,
    platform: "neutral",
    logLevel: "silent",
    external: (id) => isBuiltin(id) || (isBare(id) && isHostSpecifier(id)),
    resolve: {
      conditionNames: ["browser", ...CONDITIONS],
      mainFields: ["browser", "module", "main"],
      aliasFields: [["browser"]],
    },
  });
  try {
    const { output } = await build.generate({ format: "esm", codeSplitting: false });
    return output[0].code;
  } finally {
    await build.close();
  }
}

/** The mark of a module that stands for a server part (`serverNames`). */
const NAMES = "\0server-names:";

/**
 * The server parts `catalog` imports (`…/server`), each as the names of its methods and Workflows:
 * the app runtime asks no more of a server part, which runs in an object of its own, from the
 * Worker itself. A server part that this process cannot load (it names what only a Worker has) is
 * left whole.
 */
function serverNames(catalog: string): Plugin {
  return {
    name: "server-names",
    async resolveId(source, importer) {
      if (importer !== catalog || !/\/server(\.[jt]s)?$/.test(source)) return null;
      const resolved = await this.resolve(source, importer, { skipSelf: true });
      return resolved && !resolved.external ? NAMES + resolved.id : null;
    },
    async load(id) {
      if (!id.startsWith(NAMES)) return null;
      const file = id.slice(NAMES.length);
      const module = await import(pathToFileURL(file).href).catch(() => undefined);
      const { server } = (module ?? {}) as { server?: ServerMethods };
      if (!server) return `export * from ${JSON.stringify(file)};`;
      const names = Object.keys(server).filter((n) => typeof server[n] === "function");
      const workflows = serverWorkflowsOf(server).map((w) => w.name);
      const sdk = await this.resolve("@statewalker/core.sdk", catalog);
      return [
        `import { defineServer } from ${JSON.stringify(sdk?.id)};`,
        `const elsewhere = () => { throw new Error("A server part runs in its own object"); };`,
        `export const server = defineServer({`,
        ...names.map((n) => `  ${JSON.stringify(n)}: elsewhere,`),
        `}, { workflows: {`,
        ...workflows.map((n) => `  ${JSON.stringify(n)}: class {},`),
        `} });`,
      ].join("\n");
    },
  };
}

/**
 * The host release's runtime modules (core.host.workerd `RuntimeRelease`, statewalker/statewalker-root#982):
 * the map an app runtime's supervisor gives the runtime's code, one per repository version. It
 * holds the runtime core, the platform modules of `specifiers` (`RELEASE_SPECIFIERS` and any
 * other a fragment of the store imports, such as a fragment's `/api`), resolved from `from`, and
 * the compiled-in catalog: the module `catalog`, whose default export is the `Catalog`. Built
 * once per host release; an archive built against `specifiers` (`buildFragmentArchive`) loads
 * into it. `setup`: a module the app runtime's code imports first, the storage backends the
 * application enables beside the host's own.
 */
export async function buildRuntimeRelease(options: {
  catalog: string;
  from: string;
  specifiers?: Iterable<string>;
  setup?: string;
}): Promise<{ modules: SharedModules["modules"]; catalog: string; hash: string }> {
  const specifiers = new Set([...RELEASE_SPECIFIERS, ...(options.specifiers ?? [])]);
  const catalog = resolve(options.catalog);
  const setup = options.setup && resolve(options.setup);
  const shared = await buildSharedModules(specifiers, {
    from: options.from,
    entries: { [RELEASE_CATALOG]: catalog },
    plugins: [
      serverNames(catalog),
      ...(setup ? [importedFirst(setup, await inOnePiece(setup), catalog)] : []),
    ],
  });
  return { modules: shared.modules, catalog: RELEASE_CATALOG, hash: shared.hash };
}
