// The kitchen sink's build: its folder, its catalog and its fragments' folders, on
// @statewalker/devkit.app.node's builder (the conventions and the bundles are described there).
//
// `node scripts/build.ts` builds workerd/ and web/build/; `node scripts/build.ts cloudflare` the
// Cloudflare deployment in cloudflare/.

import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { appBuilder, type BuildOptions } from "@statewalker/devkit.app.node";
import type { HostApp } from "@statewalker/devkit.app.node/hosts";
import { shipPdfium } from "../../../fragments/org.statewalker.pdf-tools/scripts/ship-pdfium.ts";
import { shipSite } from "../../../fragments/org.statewalker.sql-tables/scripts/site.ts";
import { catalog } from "../catalog.ts";
import pkg from "../package.json" with { type: "json" };
import { catalog as applications } from "./applications.ts";

export const root = new URL("..", import.meta.url).pathname;

/** The folder holding a fragment's index.ts: its package's `fragments/<id>/src` in the repository;
 * for a fragment's default translation sidecar (`<host>.l10n`), its host package's `./l10n` entry,
 * `fragments/<host>/src/l10n`. */
export const fragmentFolder = (id: string): string => {
  const own = new URL(`../../../fragments/${id}/src`, import.meta.url).pathname;
  const host = /^(.+)\.l10n$/.exec(id)?.[1];
  return host && !existsSync(own)
    ? new URL(`../../../fragments/${host}/src/l10n`, import.meta.url).pathname
    : own;
};

/** What an installed fragment may import of the fragments here: their `/api`. */
const APIS = Object.keys(pkg.dependencies)
  .filter((name) => /^@statewalker\/(system|fragment)\./.test(name))
  .map((name) => `${name}/api`);

const build = {
  root,
  catalog,
  fragmentFolder,
  // it installs fragments while it runs, with their server parts and their own views
  runtimeRelease: { catalog: `${root}catalog.ts`, specifiers: APIS, servers: true },
  installedClients: true,
  vendor: [
    // PDFium's wasm, for the PDF fragment
    { from: "@embedpdf/pdfium", files: /^pdfium\.wasm$/, to: "vendor/embedpdf" },
    // SQLite for CellB in a tab
    { from: "@sqlite.org/sqlite-wasm", files: /^sqlite3\.wasm$/, to: "." },
    // esbuild for the server bundles a tab builds (org.statewalker.build-bundle)
    { from: "esbuild-wasm/package.json", files: /^esbuild\.wasm$/, to: "." },
    // TypeScript's libraries for the language service in a tab (org.statewalker.typescript)
    { from: "typescript-js/lib/lib.es5.d.ts", files: /^lib\.[a-z0-9.]+\.d\.ts$/, to: "typescript" },
    // DuckDB for the SQL the runtime answers in a tab (org.statewalker.sql-tables)
    { from: "@statewalker/fragment.sql-tables/duckdb.wasm", files: /\.wasm$/, to: "duckdb" },
  ],
};
const builder = appBuilder(build);

export const { catalogFragments } = builder;

let shipping: Promise<unknown> | undefined;
/** What the sites of notebooks ask in SQL with, among the files the application ships
 * (shipped/org.statewalker.sql-tables/), and PDFium, which draws the pages of PDFs as pictures
 * (shipped/org.statewalker.pdf-tools/). */
const ship = () => {
  shipping ??= Promise.all([shipSite(root), shipPdfium(root)]);
  return shipping;
};

/** TypeScript's libraries as one module of the Worker, which has no folder to read them from
 * (src/hosts/entry-workerd.ts): workerd/typescript-libs.json. */
function writeTypeScriptLibs(root: string) {
  const lib = dirname(createRequire(import.meta.url).resolve("typescript-js/lib/lib.es5.d.ts"));
  const files = readdirSync(lib).filter((f) => /^lib\.[a-z0-9.]+\.d\.ts$/.test(f));
  mkdirSync(`${root}workerd`, { recursive: true });
  writeFileSync(
    `${root}workerd/typescript-libs.json`,
    JSON.stringify(Object.fromEntries(files.map((f) => [f, readFileSync(`${lib}/${f}`, "utf8")]))),
  );
}

export const buildWeb = async (...options: Parameters<typeof builder.buildWeb>) => {
  await ship();
  return builder.buildWeb(...options);
};
export const buildWorkerd = async (options?: BuildOptions) => {
  await ship();
  writeTypeScriptLibs(root);
  return builder.buildWorkerd(options);
};
export const buildCloudflare = async (prefix: string, options?: BuildOptions) => {
  await ship();
  writeTypeScriptLibs(root);
  return builder.buildCloudflare(prefix, options);
};

/** This application, as @statewalker/devkit.app.node/hosts runs it. */
export const app: HostApp = {
  root,
  name: "kitchen-sink",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
  // the runtime in this process (the node host, `serve node`): S3, and TypeScript's libraries from
  // the package, and DuckDB; esbuild-wasm runs as it is on Node
  backends: async () => {
    await ship();
    await import("../src/hosts/backends.ts");
    const { useTypeScriptLibs } = await import("@statewalker/fragment.typescript/libs");
    const { nodeLibs } = await import("@statewalker/fragment.typescript/node");
    useTypeScriptLibs(nodeLibs);
    const { useDuckDb } = await import("@statewalker/fragment.sql-tables/engine");
    const { nodeDuckDb } = await import("@statewalker/fragment.sql-tables/node");
    useDuckDb(nodeDuckDb);
  },
  // the session origins on the loopback, `ps-<name>.localhost` (PeerShare's, the preview's and the
  // sites'): PeerShare's session shell, from the build
  hosts: [
    {
      match: /^ps-[a-z0-9-]+\.localhost$/,
      root: `${root}web/build/fragments/org.statewalker.peershare/assets/shell`,
    },
  ],
};

/** The same hosts on a server with three applications (applications.ts), for the scenario of two
 * accounts (users.ts): its Worker's entries and bindings, copied beside another catalog into
 * data/applications/, where its builds and its data go too. */
export function applicationsApp(): HostApp {
  const at = `${root}data/applications/`;
  rmSync(at, { recursive: true, force: true });
  for (const path of ["src/hosts", "wrangler.jsonc"])
    cpSync(`${root}${path}`, `${at}${path}`, { recursive: true });
  writeFileSync(
    `${at}catalog.ts`,
    `// Written by scripts/build.ts.
export { catalog, default } from "../../scripts/applications.ts";
`,
  );
  const builder = appBuilder({
    ...build,
    root: at,
    catalog: applications,
    runtimeRelease: { ...build.runtimeRelease, catalog: `${at}catalog.ts` },
  });
  return {
    ...app,
    root: at,
    catalog: applications,
    buildWorkerd(options) {
      writeTypeScriptLibs(at);
      return builder.buildWorkerd(options);
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === "cloudflare") {
  const { folders } = await buildCloudflare("kitchen-sink");
  console.log(`built: ${folders.map((f) => f.slice(root.length)).join(", ")}`);
} else if (import.meta.url === `file://${process.argv[1]}`) {
  await buildWorkerd();
  await buildWeb();
  console.log("built: workerd/, web/build/");
}
