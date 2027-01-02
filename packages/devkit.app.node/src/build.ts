// The bundles of an application on the platform, with Rolldown (TypeScript in, ES modules out),
// by the folder conventions of an application (every folder of apps/, statewalker-platform#338):
//   src/hosts/entry-workerd.ts, entry-node.ts, entry-browser.ts  its catalog on each host
//   src/hosts/backends.ts (optional)                              the storage backends it enables
//   src/hosts/<fragment id>.ts (optional)                         what one fragment's server part needs of its host
//                                                                 (esbuild's WASM), where it has a Worker of its own
//                                                                 beyond the hosts' own (S3)
//   web/main.tsx, web/styles.css, web/cellb-host.ts               its page
//   web/assets/ (optional)                                        the page's own files (its brand's)
//   wrangler.jsonc                                                its Worker's configuration
// `appBuilder({ root, catalog, fragmentFolder })` gives:
//   buildWorkerd()  src/hosts/entry-workerd.ts -> workerd/worker.js (one module: workerd resolves no
//                   npm packages; `cloudflare:workers` stays an import), and entry-node.ts ->
//                   workerd/worker-node.js, the Worker CellB on Node loads (its `node:` imports stay
//                   imports). Both resolve packages as a browser does: the AWS SDK's fetch-based
//                   build (its package.json "browser" field), which CellB's own bundling would not pick
//   buildWeb()      web/build: the page (app.js, React; app.css, Tailwind) and the fragments' client
//                   halves (fragments/<id>.js, and the entries they declare, fragments/<id>/<name>.js)
//                   in one build, sharing chunks/, with the workers and the WebAssembly modules
//                   their packages name by `import.meta.url` (urls.ts); CellB's worker host
//                   (cellb-host.js) and its isolate's (cellb-isolate.js), the page's own assets (assets/, from web/assets/), the
//                   fragments' assets (fragments/<id>/assets/: icons, a sidecar's per language),
//                   the Worker for the browser (worker.js, by cellb's bundleWorkerForBrowser),
//                   wrangler.json, the files the page loads at run time
//                   (`vendor`: EmbedPDF, sqlite3.wasm), and the ServiceWorker that keeps all of it
//                   for use without a network (offline.js)
//   buildCloudflare(prefix)  cloudflare/: the Cloudflare deployment (statewalker-root#742), its
//                   configurations generated from the catalog (@statewalker/core.host.workerd): the
//                   app runtime's Worker (cloudflare/<prefix>/) and one Worker per fragment with a
//                   server half (cloudflare/<prefix>-<id>/: a generated entry over fragmentWorker and
//                   that fragment alone), each an index.js and its wrangler.json; a deployment is
//                   `wrangler deploy -c <folder>/wrangler.json` per Worker. The bindings go both
//                   ways (the runtime's to each fragment Worker, each fragment Worker's back to
//                   the runtime's RuntimeEntrypoint, #428), so a first deployment is in two steps:
//                   the runtime's Worker without its `services`, then the fragment Workers, then the
//                   runtime's Worker again as generated. Later deployments: the runtime's Worker
//                   first (it exports RuntimeEntrypoint), then the fragment Workers.
//                   An application whose app runtimes are supervised (`runtimeRelease`) is ONE
//                   Worker instead (ADR generic-fragment-do-and-run-time-loaded-code point 1,
//                   statewalker/statewalker-root#984): its own wrangler.jsonc's, as on workerd and
//                   CellB, deployed once by one `wrangler deploy`, whatever fragments its runtimes
//                   install (cloudflare/<prefix>/)
// Packages resolve from the application (its package.json), not from here.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type { KeptBuild } from "@statewalker/core.host.browser/offline";
import {
  type CloudflareConfig,
  catalogWorkflows,
  cloudflareConfig,
  FACET_SPECIFIER,
  shippedAssets,
  withWranglerBigFiles,
  withWranglerObjects,
  wranglerWorkflows,
} from "@statewalker/core.host.workerd";
import {
  type AnyFragment,
  type Catalog,
  declaredContributions,
  newCatalog,
  objectsOf,
  STYLE_NAMES,
  type StyleName,
  stateDeclarationOf,
} from "@statewalker/core.sdk";
import { rolldown } from "rolldown";
import { buildRuntimeRelease, buildSharedModules, RELEASE_SPECIFIERS } from "./archive.js";
import { nameByContent } from "./names.js";
import { sharedFiles, sharedInputs, sharedModulesOfPage } from "./page-modules.js";
import { stylesLeftOut } from "./styles.js";
import { urlsBeside } from "./urls.js";

/** A WebAssembly module a bundled package imports (a Durable Object class's, statewalker-root#940:
 * statewalker-ai's tool bundler imports esbuild's) stays an import, by its file's absolute path:
 * the host that loads the Worker (CellB's own bundler, workerd's configuration) loads it from
 * there, wherever the application's own packages are. */
const wasmByPath = {
  name: "wasm-by-path",
  async resolveId(
    this: {
      resolve(
        source: string,
        importer?: string,
        options?: { skipSelf?: boolean },
      ): Promise<{ id: string } | null>;
    },
    source: string,
    importer?: string,
  ) {
    if (!/\.wasm$/.test(source)) return null;
    const resolved = await this.resolve(source, importer, { skipSelf: true });
    return resolved ? { id: resolved.id, external: "absolute" as const } : null;
  },
};

/** For workerd, which resolves no paths outside its configuration: a WebAssembly module is copied
 * beside the bundle (`dir`) and imported by its file name, and workerd's configuration lists each
 * `*.wasm` there as a module (hosts/run.ts). */
function wasmBeside(dir: string) {
  return {
    name: "wasm-beside",
    async resolveId(
      this: {
        resolve(
          source: string,
          importer?: string,
          options?: { skipSelf?: boolean },
        ): Promise<{ id: string } | null>;
      },
      source: string,
      importer?: string,
    ) {
      if (!/\.wasm$/.test(source)) return null;
      const resolved = await this.resolve(source, importer, { skipSelf: true });
      if (!resolved) return null;
      const name = basename(resolved.id);
      copyFileSync(resolved.id, `${dir}/${name}`);
      return { id: `./${name}`, external: true as const };
    },
  };
}

/** What a Worker's build may hold beyond a deployment's. */
/** What of an application's wrangler.jsonc a page's build adds to. */
type WranglerJson = Parameters<typeof withWranglerObjects>[1] & {
  r2_buckets?: { binding: string; bucket_name: string }[];
  main?: string;
  compatibility_flags?: string[];
  workflows?: object[];
};

export interface BuildOptions {
  /** Keeps the development sign-in (`POST /auth/dev-login`, which `AUTH_DEV` turns on), for a host
   * run on this machine. A build has none unless asked: no setting opens it on a deployment. */
  devLogin?: boolean;
  /** A Cloudflare deployment's R2 bucket for big files (core.sdk big-files.ts), which the account
   * has to have. Without it, no fragment keeps big files there. */
  bucket?: string;
}

async function bundle(
  input: string,
  file: string,
  platform: "browser" | "neutral",
  external: (string | RegExp)[] = [],
  wasm: "by-path" | "beside" = "by-path",
  { devLogin = false }: BuildOptions = {},
) {
  const build = await rolldown({
    input,
    platform,
    external,
    logLevel: "warn",
    plugins: [wasm === "beside" ? wasmBeside(dirname(file)) : wasmByPath],
    // React's JSX runtime, and its production build
    transform: {
      jsx: { runtime: "automatic" },
      define: {
        "process.env.NODE_ENV": JSON.stringify("production"),
        STATEWALKER_DEV_LOGIN: String(devLogin), // core.host's edge
      },
    },
  });
  await build.write({ file, format: "esm", codeSplitting: false });
  await build.close();
  appendFileSync(file, `${NO_MAP}\n`);
}

/** The bundle's own source map, an empty one, on its last line. A Worker may hold code that writes
 * such a line (a TypeScript compiler, a bundler), and `wrangler dev` takes the file's last one for
 * the file's map: it ended, on the first error thrown in the Worker, for it could not read it. */
const NO_MAP = [
  // in two parts: this file holds no such line either
  "//# source",
  "MappingURL=data:application/json;base64,",
  btoa(JSON.stringify({ version: 3, sources: [], names: [], mappings: "" })),
].join("");

/** The files of the build `dir` with their hashes, and the version they make together. */
export function keptBuild(dir: string): KeptBuild {
  const hashOf = (data: Buffer | string) => createHash("sha256").update(data).digest("base64");
  const files = Object.fromEntries(
    readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((f) => !f.endsWith(".map") && !statSync(`${dir}/${f}`).isDirectory())
      .map((f) => f.split(sep).join("/"))
      .sort()
      .map((f) => [f, hashOf(readFileSync(`${dir}/${f}`))]),
  );
  return { version: hashOf(JSON.stringify(files)).slice(0, 16), files };
}

/** The files a fragment declares, copied; a declared file missing, or a file not declared,
 * fails the build (the runtime knows only the declared ones). */
export function copyAssets(from: string, fragment: AnyFragment, to: string): void {
  // a multi-locale sidecar's assets are in a folder per locale (`de/language.svg`)
  const present = existsSync(from)
    ? readdirSync(from, { recursive: true, encoding: "utf8" })
        .map((f) => f.split(sep).join("/"))
        .filter((f) => !statSync(`${from}/${f}`).isDirectory())
    : [];
  const declared = fragment.assets ?? [];
  const missing = declared.filter((f) => !present.includes(f));
  const undeclared = present.filter((f) => !declared.includes(f));
  if (missing.length || undeclared.length)
    throw new Error(
      `${fragment.id}: assets ${[...missing.map((f) => `missing ${f}`), ...undeclared.map((f) => `not declared ${f}`)].join(", ")}`,
    );
  if (!declared.length) return;
  mkdirSync(to, { recursive: true });
  for (const file of declared) {
    mkdirSync(dirname(`${to}/${file}`), { recursive: true });
    copyFileSync(`${from}/${file}`, `${to}/${file}`);
  }
}

/** The fonts of the named style `style` (core.shell.browser `./styles`), copied to
 * `<to>/fonts/<name>/`: the stylesheet that names them and the files it names. */
export async function copyStyleFonts(root: string, style: StyleName, to: string): Promise<void> {
  const shell = createRequire(`${root}package.json`).resolve(
    "@statewalker/core.shell.browser/styles",
  );
  const { STYLES }: { STYLES: Record<StyleName, { fontFiles: readonly string[] }> } = await import(
    pathToFileURL(shell).href
  );
  // the fonts are the shell's dependencies, not the application's
  const require = createRequire(shell);
  for (const font of STYLES[style]?.fontFiles ?? []) {
    const sheet = require.resolve(`@fontsource-variable/${font}/wght.css`);
    const css = readFileSync(sheet, "utf8");
    const out = `${to}/fonts/${font}`;
    mkdirSync(`${out}/files`, { recursive: true });
    writeFileSync(`${out}/wght.css`, css);
    for (const [, file] of css.matchAll(/url\(\.\/(files\/[\w.-]+)\)/g))
      copyFileSync(`${dirname(sheet)}/${file}`, `${out}/${file}`);
  }
}

/** The fragments of `catalog` the application at `root` ships files for (core.sdk shipped.ts): those
 * that declare them and have a folder in its `shipped/`. */
export const shippedTo = (root: string, catalog: Catalog): string[] =>
  [...catalog.fragments.values()]
    .filter((f) => f.bindings?.shipped && existsSync(`${root}shipped/${f.id}`))
    .map((f) => f.id);

/** The shipped files of the fragments `ids`, copied to `to`, each fragment's under its id. */
export function copyShipped(root: string, to: string, ids: readonly string[]): void {
  for (const id of ids) cpSync(`${root}shipped/${id}`, `${to}/${id}`, { recursive: true });
}

/** The binary `name` of the packages installed for `root` (ends with "/"): its own
 * node_modules/.bin, else the nearest folder above it that has it, as a package manager finds a
 * dependency (an application inside a package's folder, a fragment's test application, has none
 * of its own). */
export function binOf(root: string, name: string): string {
  for (let dir = root.replace(/\/$/, ""); ; dir = dirname(dir)) {
    const bin = `${dir}/node_modules/.bin/${name}`;
    if (existsSync(bin)) return bin;
    if (dirname(dir) === dir) return `${root}node_modules/.bin/${name}`;
  }
}

/** The page's build inputs: the page (web/main.tsx), each fragment's client half
 * (`fragments/<id>`) and the other modules it declares (`client.entries`: `fragments/<id>/<name>`,
 * a page an iframe loads), in one build so they share chunks. */
export function webInputs(
  root: string,
  fragments: readonly { folder: string; fragment: AnyFragment }[],
): Record<string, string> {
  const input: Record<string, string> = { app: `${root}web/main.tsx` };
  for (const { folder, fragment } of fragments) {
    if (!fragment.client) continue;
    input[`fragments/${fragment.id}`] = `${folder}/${fragment.client.source}`;
    for (const [name, source] of Object.entries(fragment.client.entries ?? {})) {
      if (!/^[a-z][a-z0-9-]*$/.test(name))
        throw new Error(`${fragment.id}: client entry "${name}" is not a lowercase name`);
      input[`fragments/${fragment.id}/${name}`] = `${folder}/${source}`;
    }
  }
  return input;
}

/** An application to build: its folder (ending with "/"), its catalog, where each fragment's
 * index.ts is, and the files its page loads at run time (`from` a package's entry's folder, the
 * files matching `files`, into build/`to`). */
export interface AppBuild {
  root: string;
  catalog: Catalog;
  fragmentFolder(id: string): string;
  vendor?: readonly { from: string; files: RegExp; to: string }[];
  /**
   * The host release's runtime modules, for an application whose app runtimes are supervised
   * (core.host.workerd `runtimeSupervisor`, statewalker/statewalker-root#982): its compiled-in
   * catalog's module (default export) and the platform modules beyond `RELEASE_SPECIFIERS` that
   * the archives it installs may import. The builds then write
   * `workerd/runtime-release.json`, which the entry imports. `servers`: it installs fragments with
   * a server part too, so `workerd/shared-modules.json` is written as well, the modules those
   * server parts are given (`runtimeWorker(catalog, { shared })`).
   */
  runtimeRelease?: { catalog: string; specifiers?: string[]; servers?: boolean };
  /**
   * Whether the page runs the client halves of fragments installed from the archive store
   * (statewalker/statewalker-platform#724), for the runtime's owner only: off unless asked. The
   * code runs in the page, with the owner's session: whoever may install fragments in a runtime
   * may then act as its owner. `buildWeb` then writes the page's shared modules, `shared.json` and
   * `shared/`, which those client halves import (page-modules.ts).
   */
  installedClients?: boolean;
}

/** The builds of `app` (above). */
export function appBuilder(app: AppBuild) {
  const { root, catalog, fragmentFolder, vendor = [] } = app;
  const require = createRequire(`${root}package.json`);
  /** Every fragment of the catalog, with its folder. */
  const catalogFragments = (): { folder: string; fragment: AnyFragment }[] =>
    [...catalog.fragments.values()].map((fragment) => ({
      folder: fragmentFolder(fragment.id),
      fragment,
    }));

  /** The Worker module to bundle for `entry`: the entry itself, or, when the catalog's fragments
   * declare Workflows, a module generated beside it that also exports each Workflow's class under
   * its name (statewalker/statewalker-root#879: workerd and CellB find a Workflow's class by its
   * export name, and run one Workflow per class). The entry then exports `workflows`, the
   * Worker's classes (`export const { …, workflows } = runtimeWorker(catalog)`). */
  function workerModule(entry: string): string {
    const workflows = catalogWorkflows(catalog);
    // the fragments' Durable Object classes, from their modules (statewalker/statewalker-root#940)
    const objects = objectsOf(catalog);
    if (!workflows.length && !objects.length) return entry;
    const generated = `${root}workerd/${basename(entry, ".ts")}.generated.ts`;
    mkdirSync(`${root}workerd`, { recursive: true });
    writeFileSync(
      generated,
      `// Generated by @statewalker/devkit.app.node buildWorkerd: ${basename(entry)} with its
// Workflows' and Durable Objects' classes exported under their names.
${workflows.length ? `import { workflows } from "${entry}";\n` : ""}
export * from "${entry}";
export { default } from "${entry}";
${workflows.map((w) => `export const ${w.className} = workflows.${w.className};\n`).join("")}${objects
  .map((o) => `export { ${o.export} as ${o.className} } from "${o.module}";\n`)
  .join("")}`,
    );
    return generated;
  }

  /** The tab's Worker entry. With Node's polyfills (`nodeCompat`), a module first marks the
   * polyfilled `process` as a browser's, so that a library that tells Node by it (TypeScript's
   * `sys`, which then reads `__filename`) still takes the tab for a browser. */
  function browserEntry(nodeCompat: boolean): string {
    const entry = `${root}src/hosts/entry-browser.ts`;
    if (!nodeCompat) return entry;
    mkdirSync(`${root}workerd`, { recursive: true });
    const mark = `${root}workerd/browser-process.generated.ts`;
    writeFileSync(
      mark,
      `// Generated by @statewalker/devkit.app.node buildWeb: the polyfilled process is a browser's.
// (\`process\` as a free name: the one the polyfills give every module, not globalThis's)
declare const process: { browser?: boolean } | undefined;
if (typeof process !== "undefined") process.browser = true;
`,
    );
    const wrapped = `${root}workerd/entry-browser.node-compat.generated.ts`;
    writeFileSync(
      wrapped,
      `// Generated by @statewalker/devkit.app.node buildWeb: ${basename(entry)}, after the mark.
import "./browser-process.generated.ts";
export * from "${entry}";
export { default } from "${entry}";
`,
    );
    return wrapped;
  }

  /** Writes the host release's runtime modules, which a supervised application's entry imports. */
  async function writeRelease(): Promise<void> {
    mkdirSync(`${root}workerd`, { recursive: true });
    if (!app.runtimeRelease) return;
    // an app runtime opens its storages itself: it has the application's backends, as its Worker has
    const backends = `${root}src/hosts/backends.ts`;
    const release = await buildRuntimeRelease({
      ...app.runtimeRelease,
      from: root,
      ...(existsSync(backends) && { setup: backends }),
    });
    writeFileSync(`${root}workerd/runtime-release.json`, JSON.stringify(release));
    if (!app.runtimeRelease.servers) return;
    const shared = await buildSharedModules(
      [FACET_SPECIFIER, ...RELEASE_SPECIFIERS, ...(app.runtimeRelease.specifiers ?? [])],
      { from: root },
    );
    writeFileSync(`${root}workerd/shared-modules.json`, JSON.stringify(shared));
  }

  /** The application's wrangler.jsonc, its line comments dropped. */
  const wranglerJson = () =>
    JSON.parse(readFileSync(`${root}wrangler.jsonc`, "utf8").replace(/^\s*\/\/.*$/gm, ""));

  /** The one Worker of a supervised application on Cloudflare, in `<out>/<prefix>/`: the
   * application's own configuration, under the deployment's name. A Workflow's name is the
   * account's, so the deployment's name goes before it. */
  async function buildOneWorker(prefix: string, out: string, options?: BuildOptions) {
    const own = wranglerJson();
    const workflows = [...(own.workflows ?? []), ...wranglerWorkflows(catalog)];
    const runtime = {
      ...withWranglerObjects(
        catalog,
        options?.bucket ? withWranglerBigFiles(catalog, own, options.bucket) : own,
      ),
      name: prefix,
      main: "index.js",
      no_bundle: true as const,
      ...(workflows.length
        ? { workflows: workflows.map((w) => ({ ...w, name: `${prefix}-${w.name}` })) }
        : {}),
    } as CloudflareConfig["runtime"];
    const folder = `${out}/${prefix}`;
    mkdirSync(folder, { recursive: true });
    const shipped = shippedTo(root, catalog);
    if (shipped.length) {
      runtime.assets = shippedAssets("shipped");
      copyShipped(root, `${folder}/shipped`, shipped);
    }
    writeFileSync(`${folder}/wrangler.json`, `${JSON.stringify(runtime, null, 2)}\n`);
    await writeRelease();
    await bundle(
      workerModule(`${root}src/hosts/entry-workerd.ts`),
      `${folder}/index.js`,
      "browser",
      ["cloudflare:workers"],
      "beside",
      options,
    );
    return { config: { runtime, fragments: [] }, folders: [folder] };
  }

  async function buildWorkerd(options?: BuildOptions): Promise<void> {
    await writeRelease();
    await bundle(
      workerModule(`${root}src/hosts/entry-workerd.ts`),
      `${root}workerd/worker.js`,
      "browser",
      ["cloudflare:workers"],
      "beside",
      options,
    );
    await bundle(
      workerModule(`${root}src/hosts/entry-node.ts`),
      `${root}workerd/worker-node.js`,
      "browser",
      ["cloudflare:workers", /^node:/],
      "by-path",
      options,
    );
  }

  /** The Cloudflare deployment in cloudflare/ (one folder per Worker); returns its configurations
   * and each Worker's folder. */
  async function buildCloudflare(
    prefix: string,
    options?: BuildOptions,
  ): Promise<{ config: CloudflareConfig; folders: string[] }> {
    const out = `${root}cloudflare`;
    rmSync(out, { recursive: true, force: true });
    if (app.runtimeRelease) return buildOneWorker(prefix, out, options);
    const config = cloudflareConfig(catalog, {
      prefix,
      compatibilityDate: "2026-11-01",
      ships: (id) => existsSync(`${root}shipped/${id}`),
      ...(options?.bucket ? { bucket: options.bucket } : {}),
    });
    const write = (name: string, wrangler: object) => {
      mkdirSync(`${out}/${name}`, { recursive: true });
      writeFileSync(`${out}/${name}/wrangler.json`, `${JSON.stringify(wrangler, null, 2)}\n`);
      return `${out}/${name}`;
    };
    const folders = [write(config.runtime.name, config.runtime)];
    // its WebAssembly (esbuild's, that its entry hands over) beside it, uploaded as modules
    await bundle(
      `${root}src/hosts/entry-workerd.ts`,
      `${folders[0]}/index.js`,
      "browser",
      ["cloudflare:workers"],
      "beside",
      options,
    );
    for (const { id, config: worker } of config.fragments) {
      const folder = write(worker.name, worker);
      folders.push(folder);
      if (worker.assets) copyShipped(root, `${folder}/shipped`, [id]);
      const fragment = catalog.fragments.get(id);
      const objects = fragment ? objectsOf(newCatalog([], [fragment])) : [];
      // the application's storage backends, and what this fragment's server part needs of its host
      const setup = [`${root}src/hosts/backends.ts`, `${root}src/hosts/${id}.ts`]
        .filter((file) => existsSync(file))
        .map((file) => `import "${file}";\n  `)
        .join("");
      // halves built alone (a `./server` entry, src/server.ts exporting `server`) are paired here,
      // as the application's catalog pairs them (ADR fragment-declaration-api, amendment of
      // 2026-12-21); a fragment whose definition carries its server part is left as it is
      const serverFile = `${fragmentFolder(id)}/server.ts`;
      const split =
        existsSync(serverFile) && /^export const server\b/m.test(readFileSync(serverFile, "utf8"));
      writeFileSync(
        `${folder}/entry.ts`,
        `// Generated by @statewalker/devkit.app.node buildCloudflare: the Worker of ${id}.
  ${setup}import runtime from "${fragmentFolder(id)}/index.ts";
${split ? `  import { server } from "${serverFile}";\n  import { withServer } from "@statewalker/core.sdk";\n` : ""}  import { fragmentWorker } from "@statewalker/core.host.workerd/worker";

  const fragment = ${split ? "withServer(runtime, server)" : "runtime"};
  const shell = fragmentWorker(fragment);
  export const { FragmentDO, FragmentEntrypoint } = shell;
${(worker.workflows ?? []).map((w) => `  export const ${w.class_name} = shell.workflows.${w.class_name};\n`).join("")}${objects.map((o) => `  export { ${o.export} as ${o.className} } from "${o.module}";\n`).join("")}
  export default { fetch: () => new Response("Not found", { status: 404 }) };
  `,
      );
      // the harness's WebAssembly (its Durable Objects') beside the Worker, uploaded as a module
      await bundle(
        `${folder}/entry.ts`,
        `${folder}/index.js`,
        "browser",
        ["cloudflare:workers"],
        "beside",
      );
    }
    return { config, folders };
  }

  async function buildWeb(): Promise<void> {
    const out = `${root}web/build`;
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    // The page and the fragments' client halves, in one build: what they share (React, CodeMirror,
    // PortableText) is one chunk (chunks/), loaded once, so a client half may render with the page's
    // React. Each client half is fragments/<folder>/<client.source> -> build/fragments/<id>.js.
    const fragments = catalogFragments();
    const input = {
      ...webInputs(root, fragments),
      ...(app.installedClients ? sharedInputs() : {}),
    };
    const page = await rolldown({
      input,
      platform: "browser",
      logLevel: "warn",
      plugins: [
        ...(app.installedClients ? [sharedModulesOfPage(root)] : []),
        urlsBeside(),
        stylesLeftOut(),
      ],
      transform: {
        jsx: { runtime: "automatic" },
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
      },
    });
    await page.write({
      dir: out,
      format: "esm",
      entryFileNames: "[name].js",
      chunkFileNames: "chunks/[name]-[hash].js",
      assetFileNames: "chunks/[name]-[hash][extname]",
    });
    await page.close();
    nameByContent(out);
    if (app.installedClients)
      writeFileSync(`${out}/shared.json`, `${JSON.stringify(sharedFiles(), null, 2)}\n`);
    // Tailwind v4 (with shadcn/ui's tokens and DockView's theme): web/styles.css -> app.css
    execFileSync(
      binOf(root, "tailwindcss"),
      ["-i", `${root}web/styles.css`, "-o", `${out}/app.css`, "--minify"],
      { cwd: root, stdio: ["ignore", "ignore", "inherit"] },
    );
    await bundle(`${root}web/cellb-host.ts`, `${out}/cellb-host.js`, "browser");
    // CellB's isolate worker beside it: what a fragment loads runs there (core.host.browser)
    await bundle(
      createRequire(require.resolve("@statewalker/core.host.browser/worker")).resolve(
        "@statewalker/cellb/isolate-worker",
      ),
      `${out}/cellb-isolate.js`,
      "browser",
    );

    // The page's own assets (its brand's logo, favicon and fonts, statewalker-root#915):
    // web/assets/ -> build/assets/, where the brand's relative URLs point
    if (existsSync(`${root}web/assets`))
      cpSync(`${root}web/assets`, `${out}/assets`, { recursive: true });

    // The fonts of the named styles its applications' brands stand on (statewalker/statewalker-root#1211)
    // or a person may choose in them
    const styles = [...catalog.applications.values()].flatMap(({ branding }) => [
      ...(branding?.style ? [branding.style] : []),
      ...(branding?.personal?.styles === true ? STYLE_NAMES : (branding?.personal?.styles ?? [])),
    ]);
    for (const style of new Set(styles)) await copyStyleFonts(root, style, out);

    // The fragments' assets: fragments/<folder>/assets/<file> -> build/fragments/<id>/assets/<file>
    for (const { folder, fragment } of fragments)
      copyAssets(`${folder}/assets`, fragment, `${out}/fragments/${fragment.id}/assets`);

    // the files the page loads at run time, as their packages publish them
    for (const { from, files, to } of vendor) {
      const dir = dirname(require.resolve(from));
      mkdirSync(`${out}/${to}`, { recursive: true });
      for (const file of readdirSync(dir).filter((f) => files.test(f)))
        copyFileSync(`${dir}/${file}`, `${out}/${to}/${file}`);
    }

    await writeRelease();
    const { bundleWorkerForBrowser } = await import("@statewalker/cellb/node");
    // a fragment's Durable Object classes (statewalker-ai's harness, statewalker/statewalker-root#942)
    // import `node:` modules: their polyfills, then
    const nodeCompat = objectsOf(catalog).length > 0;
    writeFileSync(
      `${out}/worker.js`,
      await bundleWorkerForBrowser(workerModule(browserEntry(nodeCompat)), { nodeCompat }),
    );
    const wrangler = wranglerJson();
    // the shipped files beside the page: the tab's Worker fetches them there
    const shipped = shippedTo(root, catalog);
    copyShipped(root, `${out}/shipped`, shipped);
    if (shipped.length) wrangler.vars = { ...wrangler.vars, SHIPPED_URL: "./shipped/" };
    // the fragments' Workflows, on CellB's engine in the tab (statewalker/statewalker-root#879)
    const workflows = wranglerWorkflows(catalog);
    writeFileSync(
      `${out}/wrangler.json`,
      JSON.stringify(
        // the fragments' Durable Object classes, bound as on the other CellB hosts (#940, #942)
        withWranglerObjects(catalog, {
          // the big files in the browser's storage, beside the rest (core.sdk big-files.ts)
          ...withWranglerBigFiles(catalog, wrangler as WranglerJson),
          main: "worker.js",
          // the Worker's variables stay out of `process.env`, which CellB shares with loaded code
          compatibility_flags: nodeCompat
            ? ["nodejs_compat", "nodejs_compat_do_not_populate_process_env"]
            : [],
          ...(workflows.length ? { workflows: [...(wrangler.workflows ?? []), ...workflows] } : {}),
        }),
      ),
    );
    // last, as it names every other file: the ServiceWorker that keeps the page for use without a
    // network (statewalker/statewalker-root#1224)
    const kept = keptBuild(out);
    const offline = `${out}/offline.js`;
    await bundle(
      require.resolve("@statewalker/core.host.browser/offline-worker"),
      offline,
      "browser",
    );
    writeFileSync(
      offline,
      `self.statewalkerBuild = ${JSON.stringify(kept)};\n${readFileSync(offline, "utf8")}`,
    );
  }

  return { buildWorkerd, buildWeb, buildCloudflare, catalogFragments };
}

// ---- the checkers a fragment's Worker carries (statewalker/statewalker-root#1031) --------------

/** What marks a schema library's checker in a bundle, by its Standard Schema vendor: one of
 * @cfworker/json-schema's messages for core.sdk's `s.*` ("statewalker"), Valibot's vendor. */
export const CHECKER_MARKERS: Readonly<Record<string, RegExp>> = {
  statewalker: /False boolean schema\./,
  valibot: /vendor:\s*"valibot"/,
};

/** The checkers `bundle` carries: the vendors of CHECKER_MARKERS found in it. */
export const checkersIn = (bundle: string): Set<string> =>
  new Set(Object.keys(CHECKER_MARKERS).filter((v) => CHECKER_MARKERS[v]?.test(bundle)));

/**
 * The checkers `fragment`'s own schemas need, by vendor: those of its commands' schemas (its
 * tokens are made in its Worker) and of its stored state's. Each schema brings its own checker
 * (ADR fragment-declaration-api, amendment "Standard Schema is the validation API") and no host or
 * cell installs one, so a fragment's Worker carries these and no other; plain JSON Schema loads
 * none there (the runtime checks it). Read from a fragment declared as data (`contributes: [...]`).
 */
export function schemaVendorsOf(fragment: AnyFragment): Set<string> {
  const vendors = new Set<string>();
  const add = (schema: unknown) => {
    const standard = (schema as { "~standard"?: { vendor?: string } } | undefined)?.["~standard"];
    if (standard?.vendor) vendors.add(standard.vendor);
  };
  for (const c of declaredContributions(fragment) ?? [])
    if (c.kind === "command") {
      add(c.input);
      add(c.output);
      for (const e of Object.values(c.errors ?? {})) add(e);
    }
  for (const schema of Object.values(stateDeclarationOf(fragment.server) ?? {})) {
    add(schema);
    add((schema as { "~map"?: unknown })["~map"]);
  }
  return vendors;
}
