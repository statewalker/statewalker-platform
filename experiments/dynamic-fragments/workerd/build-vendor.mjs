// The host's shared packages as one Worker Loader modules map ("vendor"): one module per package
// entry, NAMED BY ITS IMPORT SPECIFIER ("@statewalker/core.kernel"), and their shared chunks under
// "@statewalker/_chunks/". workerd resolves a bare import against the importing module's folder,
// so a fragment archive placed at the root of the map ("fragment.<id>.<hash>.js") imports
// "@statewalker/core.kernel" and gets this very module: the map is workerd's import map. Built once
// per host release, never per fragment.
//
//   node workerd/build-vendor.mjs dist/vendor.json
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { rolldown } from "rolldown";

const out = resolve(process.argv[2] ?? "dist/vendor.json");
const require = createRequire(import.meta.url);
export const SHARED = [
  "@statewalker/core.kernel",
  "@statewalker/core.kernel/a2ui",
  "@statewalker/core.kernel/views",
  "@statewalker/core.app-runtime",
  "@statewalker/core.host.workerd/worker",
  "@statewalker/system.l10n",
  "@statewalker/system.l10n/api",
  "@statewalker/system.workbench",
  "@statewalker/system.workbench/api",
];
const input = Object.fromEntries(SHARED.map((s) => [s, require.resolve(s)]));
const bundle = await rolldown({
  input,
  platform: "neutral",
  external: (id) => /^(node|cloudflare):/.test(id),
  resolve: {
    conditionNames: ["workerd", "worker", "import", "default"],
    mainFields: ["module", "main"],
  },
});
const { output } = await bundle.generate({
  format: "esm",
  entryFileNames: "[name].js",
  chunkFileNames: "@statewalker/_chunks/[name]-[hash].js",
});
const modules = {};
for (const chunk of output) {
  if (chunk.type !== "chunk") continue;
  modules[chunk.fileName] = chunk.code;
  // an entry is also named by its bare specifier (no ".js": its type is then given explicitly),
  // re-exporting the file, so one instance serves both names
  if (chunk.isEntry) {
    const base = `./${chunk.fileName.split("/").pop()}`;
    const named = chunk.exports.filter((e) => e !== "default");
    modules[chunk.name] = {
      js: [
        named.length ? `export { ${named.join(", ")} } from "${base}";` : "",
        chunk.exports.includes("default") ? `export { default } from "${base}";` : "",
      ].join("\n"),
    };
  }
}
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify({ shared: SHARED, modules }));
const size = Object.values(modules).reduce(
  (n, m) => n + (typeof m === "string" ? m : m.js).length,
  0,
);
console.log(
  `vendor: ${Object.keys(modules).length} modules, ${(size / 1024).toFixed(0)} KiB -> ${out}`,
);
