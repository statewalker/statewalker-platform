import { build } from "esbuild";
for (const [entry, out] of [["web/cell-worker.js", "web/cell-worker.bundle.js"], ["node_modules/@statewalker/cellb/dist/isolate/isolate-worker.js", "web/isolate-worker.js"]])
  await build({ entryPoints: [entry], bundle: true, format: "esm", platform: "browser", outfile: out, logLevel: "warning" });
console.log("web built");
for (const n of ["sw", "shard", "page"])
  await build({ entryPoints: [`web/fh/${n}.js`], bundle: true, format: "esm", platform: "browser", outfile: `web/fh/${n}.bundle.js`, logLevel: "warning" });
console.log("fragment host built");
