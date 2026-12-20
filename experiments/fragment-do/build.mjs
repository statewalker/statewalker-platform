// PROTOTYPE (statewalker/statewalker-root#974): builds everything the runners load, into dist/.
//
//   dist/vendor.json        the shared packages as a Worker Loader modules map (dynamic-fragments')
//   dist/counter/           org.example.counter v1, built alone (dynamic-fragments' build-fragment)
//   dist/counter-v2/        the same with VERSION 1.1.0
//   dist/worker.js          the generic supervisor Worker (worker/supervisor.mjs), for workerd/CellB
//   dist/web/               CellB's browser host: index.html, cellb-host.js, worker.js, sqlite3.wasm
//
//   node build.mjs
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { rolldown } from "rolldown";

const here = import.meta.dirname;
const dist = join(here, "dist");
const df = join(here, "../dynamic-fragments");
const require = createRequire(import.meta.url);
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

// 1. the vendor map (dynamic-fragments' build-vendor.mjs writes dist/vendor.json from the cwd)
execFileSync(process.execPath, [join(df, "workerd/build-vendor.mjs"), join(dist, "vendor.json")], {
  cwd: df,
  stdio: "inherit",
});

// 2. the fragment alone, v1 and v2
const buildFragment = (src, out) =>
  execFileSync(process.execPath, [join(df, "build-fragment.mjs"), src, out], {
    cwd: df,
    stdio: ["ignore", "ignore", "inherit"],
  });
buildFragment(join(here, "fragment"), join(dist, "counter"));
const v2 = join(dist, "src-v2");
cpSync(join(here, "fragment"), v2, { recursive: true });
const index = join(v2, "src/index.ts");
writeFileSync(index, readFileSync(index, "utf8").replace('VERSION = "1.0.0"', 'VERSION = "1.1.0"'));
buildFragment(v2, join(dist, "counter-v2"));
rmSync(v2, { recursive: true });

// 3. the supervisor Worker
const bundle = await rolldown({
  input: join(here, "worker/supervisor.mjs"),
  platform: "neutral",
  logLevel: "warn",
  external: (id) => /^(node|cloudflare):/.test(id),
  resolve: { alias: { "./vendor.json": join(dist, "vendor.json") } },
});
const { output } = await bundle.generate({ format: "esm", codeSplitting: false });
writeFileSync(join(dist, "worker.js"), output[0].code);
console.log(`supervisor Worker: ${(output[0].code.length / 1024).toFixed(0)} KiB`);

// 4. CellB's browser host: the page, the host's Dedicated Worker, the Worker for the browser
const web = join(dist, "web");
mkdirSync(web, { recursive: true });
const host = await rolldown({
  input: join(here, "hosts/cellb-host.mjs"),
  platform: "browser",
  logLevel: "warn",
});
await host.write({ file: join(web, "cellb-host.js"), format: "esm", codeSplitting: false });
const wasm = join(dirname(require.resolve("@sqlite.org/sqlite-wasm")), "sqlite3.wasm");
cpSync(wasm, join(web, "sqlite3.wasm"));
const { bundleWorkerForBrowser } = await import("@statewalker/cellb/node");
writeFileSync(join(web, "worker.js"), await bundleWorkerForBrowser(join(dist, "worker.js")));
cpSync(join(here, "hosts/index.html"), join(web, "index.html"));
// a tab as a node of the cluster (cluster.mjs cellb-browser)
const node = await rolldown({
  input: join(here, "hosts/cellb-cluster-host.mjs"),
  platform: "browser",
  logLevel: "warn",
});
await node.write({ file: join(web, "cellb-cluster-host.js"), format: "esm", codeSplitting: false });
cpSync(join(here, "hosts/cluster.html"), join(web, "cluster.html"));
console.log("browser host: dist/web");
