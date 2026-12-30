// The Astro site's pipeline in a browser page (tests/browser.test.ts serves it): esbuild-wasm from
// the page's own server, Astro's compiler as WebAssembly and the packages from the npm registry,
// a minimal site in memory built with `buildOnce`, then its Worker module imported by the page
// and asked for "/". Answers what it saw as `globalThis.result`.

import { buildOnce, readText, writeBytes } from "@statewalker/fragment.build/builder";
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { ID } from "../../src/api.js";
import { pipeline } from "../../src/astro.js";
import { buildSite, placeOf } from "../../src/site.js";
import { trustProjectCode } from "../../src/trust.js";

// this host's operator trusts its projects' writers with its authority (src/trust.ts)
trustProjectCode();

useEsbuild(esbuildFrom({ wasmURL: new URL("/esbuild.wasm", location.href) }));

async function main() {
  const files = new MemFilesApi();
  const storage = new MemFilesApi();
  const output = new CompositeFilesApi(files, "/build");
  await writeBytes(
    files,
    "package.json",
    JSON.stringify({ name: "site", type: "module", dependencies: { astro: "7.5.2" } }),
  );
  await writeBytes(
    files,
    "astro.config.mjs",
    'import { defineConfig } from "astro/config";\nexport default defineConfig({});\n',
  );
  await writeBytes(
    files,
    "src/pages/index.astro",
    "---\nconst title: string = 'Hi from the page';\n---\n<h1>{title}</h1>\n",
  );
  const builders = pipeline(
    {
      project: { name: "site", uri: "resource://site" },
      config: {},
      files,
      output,
      outputPath: "build",
      place: (path) => new CompositeFilesApi(files, `/${path}`),
    },
    {
      place: () => placeOf(undefined),
      build: (...asked) => buildSite(undefined, ...asked),
    },
  );
  const built = await buildOnce({
    storage,
    folder: "/state",
    files,
    outputPath: "build",
    builders,
    builder: ID,
  });
  const code = await readText(files, "build/server/entry.mjs");
  let html = "";
  if (code) {
    const mod = await import(
      /* @vite-ignore */ URL.createObjectURL(new Blob([code], { type: "text/javascript" }))
    );
    const env = { ASSETS: { fetch: async () => new Response("", { status: 404 }) } };
    const res = (await mod.default.fetch(new Request("http://site.test/"), env, {
      waitUntil() {},
      passThroughOnException() {},
    })) as Response;
    html = `${res.status} ${await res.text()}`;
  }
  return { isolated: globalThis.crossOriginIsolated, problems: built.problems, html };
}

main().then(
  (r) => Object.assign(globalThis, { result: r }),
  (e) => Object.assign(globalThis, { result: { error: String(e?.stack ?? e) } }),
);
