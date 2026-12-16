// PROTOTYPE: every bundle, with Rolldown (TypeScript in, ES modules out):
//   buildWorkerd()  src/hosts/entry-workerd.ts -> workerd/worker.js (one module: workerd resolves no npm
//                   packages; `cloudflare:workers` stays an import), and src/hosts/entry-node.ts
//                   -> workerd/worker-node.js, the Worker CellB on Node loads (wrangler.jsonc
//                   `main`; its `node:` imports stay imports). Both resolve packages as a browser
//                   does: the AWS SDK's fetch-based build (its package.json "browser" field), which
//                   CellB's own esbuild bundling would not pick
//   buildWeb()      web/build: the page (app.js, React; app.css, Tailwind) and the fragments'
//                   client halves (fragments/<id>.js) in one build, sharing chunks/; CellB's
//                   worker host (cellb-host.js), the fragments' assets (fragments/<id>/assets/,
//                   from each fragment folder's assets/: icons, a sidecar's per language), the
//                   Worker for the browser
//                   (worker.js, by cellb's bundleWorkerForBrowser), wrangler.json, and the vendored
//                   files the page loads at run time (EmbedPDF, sqlite3.wasm)
//   buildCloudflare()  cloudflare/: the Cloudflare deployment (statewalker/statewalker-root#742),
//                   its configurations generated from the catalog (@statewalker/core.host.workerd cloudflare.ts): the
//                   app runtime's Worker (cloudflare/<prefix>/: src/hosts/entry-workerd.ts) and one Worker
//                   per fragment with a server half (cloudflare/<prefix>-<id>/: a generated entry
//                   over core.host.workerd fragmentWorker and that fragment alone), each an index.js
//                   and its wrangler.json. `node scripts/run.ts cloudflare` runs them under
//                   `wrangler dev`; a deployment is `wrangler deploy -c <folder>/wrangler.json`,
//                   the fragment Workers first
//
// `node scripts/build.ts` builds the first two; `node scripts/build.ts cloudflare` the third.

import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { type CloudflareConfig, cloudflareConfig } from "@statewalker/core.host.workerd";
import type { AnyFragment } from "@statewalker/core.kernel";
import { rolldown } from "rolldown";
import { catalog } from "../apps/catalog.ts";

export const root = new URL("..", import.meta.url).pathname;
const require = createRequire(import.meta.url);

async function bundle(
  input: string,
  file: string,
  platform: "browser" | "neutral",
  external: (string | RegExp)[] = [],
) {
  const build = await rolldown({
    input,
    platform,
    external,
    logLevel: "warn",
    // React's JSX runtime, and its production build
    transform: {
      jsx: { runtime: "automatic" },
      define: { "process.env.NODE_ENV": JSON.stringify("production") },
    },
  });
  await build.write({ file, format: "esm", codeSplitting: false });
  await build.close();
}

/** The files a fragment declares, copied; a declared file missing, or a file not declared,
 * fails the build (the runtime knows only the declared ones). */
export function copyAssets(from: string, fragment: AnyFragment, to: string): void {
  const present = existsSync(from) ? readdirSync(from) : [];
  const declared = fragment.assets ?? [];
  const missing = declared.filter((f) => !present.includes(f));
  const undeclared = present.filter((f) => !declared.includes(f));
  if (missing.length || undeclared.length)
    throw new Error(
      `${fragment.id}: assets ${[...missing.map((f) => `missing ${f}`), ...undeclared.map((f) => `not declared ${f}`)].join(", ")}`,
    );
  if (!declared.length) return;
  mkdirSync(to, { recursive: true });
  for (const file of declared) copyFileSync(`${from}/${file}`, `${to}/${file}`);
}

export async function buildWorkerd(): Promise<void> {
  mkdirSync(`${root}workerd`, { recursive: true });
  await bundle(`${root}src/hosts/entry-workerd.ts`, `${root}workerd/worker.js`, "browser", [
    "cloudflare:workers",
  ]);
  await bundle(`${root}src/hosts/entry-node.ts`, `${root}workerd/worker-node.js`, "browser", [
    "cloudflare:workers",
    /^node:/,
  ]);
}

/** The fragments' folders by fragment id. */
async function fragmentFolders(): Promise<Map<string, string>> {
  const folders = new Map<string, string>();
  for (const folder of readdirSync(`${root}fragments`)) {
    const fragment = (await import(`${root}fragments/${folder}/index.ts`)).default as AnyFragment;
    folders.set(fragment.id, folder);
  }
  return folders;
}

/** The Cloudflare deployment in cloudflare/ (one folder per Worker); returns its configurations
 * and each Worker's folder. */
export async function buildCloudflare(
  prefix = "platform-model",
): Promise<{ config: CloudflareConfig; folders: string[] }> {
  const out = `${root}cloudflare`;
  rmSync(out, { recursive: true, force: true });
  const config = cloudflareConfig(catalog, { prefix, compatibilityDate: "2026-11-01" });
  const write = (name: string, wrangler: object) => {
    mkdirSync(`${out}/${name}`, { recursive: true });
    writeFileSync(`${out}/${name}/wrangler.json`, `${JSON.stringify(wrangler, null, 2)}\n`);
    return `${out}/${name}`;
  };
  const folders = [write(config.runtime.name, config.runtime)];
  await bundle(`${root}src/hosts/entry-workerd.ts`, `${folders[0]}/index.js`, "browser", [
    "cloudflare:workers",
  ]);
  const byId = await fragmentFolders();
  for (const { id, config: worker } of config.fragments) {
    const folder = write(worker.name, worker);
    folders.push(folder);
    const source = byId.get(id);
    if (!source) throw new Error(`No folder for fragment "${id}"`);
    writeFileSync(
      `${folder}/entry.ts`,
      `// Generated by scripts/build.ts buildCloudflare: the Worker of ${id}.
import fragment from "../../fragments/${source}/index.ts";
import { fragmentWorker } from "@statewalker/core.host.workerd/worker";

export const { FragmentDO, FragmentEntrypoint } = fragmentWorker(fragment);
export default { fetch: () => new Response("Not found", { status: 404 }) };
`,
    );
    await bundle(`${folder}/entry.ts`, `${folder}/index.js`, "browser", ["cloudflare:workers"]);
  }
  return { config, folders };
}

export async function buildWeb(): Promise<void> {
  const out = `${root}web/build`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  // The page and the fragments' client halves, in one build: what they share (React, CodeMirror,
  // PortableText) is one chunk (chunks/), loaded once, so a client half may render with the page's
  // React. Each client half is fragments/<folder>/<client.source> -> build/fragments/<id>.js.
  const input: Record<string, string> = { app: `${root}web/app.tsx` };
  const fragments: { folder: string; fragment: AnyFragment }[] = [];
  for (const folder of readdirSync(`${root}fragments`)) {
    const fragment = (await import(`${root}fragments/${folder}/index.ts`)).default as AnyFragment;
    fragments.push({ folder, fragment });
    if (fragment.client)
      input[`fragments/${fragment.id}`] = `${root}fragments/${folder}/${fragment.client.source}`;
  }
  const page = await rolldown({
    input,
    platform: "browser",
    logLevel: "warn",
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
  });
  await page.close();
  // Tailwind v4 (with shadcn/ui's tokens and DockView's theme): web/styles.css -> app.css
  execFileSync(
    `${root}node_modules/.bin/tailwindcss`,
    ["-i", `${root}web/styles.css`, "-o", `${out}/app.css`, "--minify"],
    { cwd: root, stdio: ["ignore", "ignore", "inherit"] },
  );
  await bundle(`${root}web/cellb-host.ts`, `${out}/cellb-host.js`, "browser");

  // The fragments' assets: fragments/<folder>/assets/<file> -> build/fragments/<id>/assets/<file>
  for (const { folder, fragment } of fragments)
    copyAssets(
      `${root}fragments/${folder}/assets`,
      fragment,
      `${out}/fragments/${fragment.id}/assets`,
    );

  // EmbedPDF as published (self-contained ES modules + PDFium wasm), for the PDF fragment
  const embedpdf = dirname(require.resolve("@embedpdf/snippet"));
  mkdirSync(`${out}/vendor/embedpdf`, { recursive: true });
  for (const file of readdirSync(embedpdf).filter((f) => /\.(js|wasm)$/.test(f)))
    copyFileSync(`${embedpdf}/${file}`, `${out}/vendor/embedpdf/${file}`);
  copyFileSync(
    `${dirname(require.resolve("@sqlite.org/sqlite-wasm"))}/sqlite3.wasm`,
    `${out}/sqlite3.wasm`,
  );

  const { bundleWorkerForBrowser } = await import("@statewalker/cellb/node");
  writeFileSync(
    `${out}/worker.js`,
    await bundleWorkerForBrowser(`${root}src/hosts/entry-browser.ts`, { nodeCompat: false }),
  );
  const wrangler = JSON.parse(
    readFileSync(`${root}wrangler.jsonc`, "utf8").replace(/^\s*\/\/.*$/gm, ""),
  );
  writeFileSync(
    `${out}/wrangler.json`,
    JSON.stringify({ ...wrangler, main: "worker.js", compatibility_flags: [] }),
  );
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === "cloudflare") {
  const { folders } = await buildCloudflare();
  console.log(`built: ${folders.map((f) => f.slice(root.length)).join(", ")}`);
} else if (import.meta.url === `file://${process.argv[1]}`) {
  await buildWorkerd();
  await buildWeb();
  console.log("built: workerd/worker.js, web/build/");
}
