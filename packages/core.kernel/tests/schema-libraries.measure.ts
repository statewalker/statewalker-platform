// Research 10: what a server part bundled with tsdown carries when its api.ts writes schemas in a
// library, with and without the build step S4 (api.ts evaluated into plain `api.js`/`api.json`),
// and whether the emitted `api.d.ts` names the library. Run from the repository's root:
//   pnpm exec tsx --conditions=source packages/core.kernel/tests/schema-libraries.measure.ts

import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { build } from "tsdown";

// esbuild is not the kernel's dependency: the workspace's copy (research 08's sizes used it too)
const esbuild = await import(
  new URL(
    "../../../node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/lib/main.js",
    import.meta.url,
  ).pathname
);
const here = new URL("./fixtures/libraries/", import.meta.url).pathname;
const out = new URL("../.measure/", import.meta.url).pathname;
const schemaSrc = new URL("../src/schema.ts", import.meta.url).pathname;
rmSync(out, { recursive: true, force: true });

/** S4: evaluates an api module and writes it out as plain data (`api.js`) and `api.json`. */
async function emit(lib: string): Promise<string> {
  const m: Record<string, unknown> = await import(`${here}api-${lib}.ts`);
  const lines: string[] = [];
  let usesS = false;
  const json: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(m)) {
    const std = (value as { "~standard"?: { vendor?: string } })?.["~standard"];
    if (std?.vendor === "statewalker") {
      usesS = true;
      lines.push(`export const ${name} = s.json(${JSON.stringify(value)});`);
    } else if (std) throw new Error(`${lib}: export ${name} is a ${std.vendor} schema: use s.from`);
    else lines.push(`export const ${name} = ${JSON.stringify(value)};`);
    json[name] = value;
  }
  if (usesS) lines.unshift(`import { s } from ${JSON.stringify(schemaSrc)};`);
  const dir = `${out}emit-${lib}/`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}api.js`, `${lines.join("\n")}\n`);
  writeFileSync(`${dir}api.json`, `${JSON.stringify(json, null, 2)}\n`);
  return `${dir}api.js`;
}

async function bundle(name: string, api: string, tool: "tsdown" | "esbuild") {
  const dir = `${out}${tool}-${name}/`;
  // only server.ts's `./api-s.js` (zod has an `./api.js` of its own)
  const ours = (id: string, importer?: string) =>
    id === "./api-s.js" && !!importer?.endsWith("server.ts");
  const twin = {
    name: "api-twin",
    resolveId: (id: string, importer?: string) => (ours(id, importer) ? api : null),
  };
  if (tool === "tsdown")
    await build({
      config: false,
      logLevel: "silent",
      entry: { server: `${here}server.ts` },
      outDir: dir,
      format: "esm",
      platform: "neutral",
      minify: true,
      dts: false,
      noExternal: [/./],
      plugins: [twin],
    });
  else
    await esbuild.build({
      entryPoints: { server: `${here}server.ts` },
      outdir: dir,
      bundle: true,
      format: "esm",
      platform: "neutral",
      mainFields: ["module", "main"],
      minify: true,
      treeShaking: true,
      logLevel: "silent",
      plugins: [
        {
          name: "api-twin",
          setup: (b: {
            onResolve: (o: object, f: (a: { importer: string }) => object | undefined) => void;
          }) =>
            b.onResolve({ filter: /^\.\/api-s\.js$/ }, (a) =>
              ours("./api-s.js", a.importer) ? { path: api } : undefined,
            ),
        },
      ],
    });
  const file = `${dir}server.js`;
  const code = readFileSync(file);
  const text = code.toString();
  return {
    tool,
    name,
    bytes: statSync(file).size,
    gzip: gzipSync(code).length,
    valibot: text.includes("valibot"),
    zod: /\bzod\b/.test(text),
    cfworker: text.includes("@cfworker") || text.includes("ValidationError"),
  };
}

async function dts(lib: string) {
  const dir = `${out}dts-${lib}/`;
  await build({
    config: false,
    logLevel: "silent",
    entry: { api: `${here}api-${lib}.ts` },
    outDir: dir,
    format: "esm",
    dts: { emitDtsOnly: true },
    tsconfig: new URL("../tsconfig.json", import.meta.url).pathname,
    outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
  });
  const text = readFileSync(`${dir}api.d.ts`, "utf8");
  return {
    lib,
    bytes: text.length,
    // references to a library module (comments aside)
    names: (text.match(/(from |import\()"(valibot|zod|@valibot\/[^"]*)"/g) ?? []).length,
    imports: text.match(/^import .*$/gm) ?? [],
    tokens: text.slice(text.indexOf("export declare const ID")),
  };
}

const rows = [];
for (const lib of ["s", "valibot", "zod"]) {
  const s4 = await emit(lib);
  for (const tool of ["tsdown", "esbuild"] as const)
    for (const [name, api] of [
      [`${lib}-source`, `${here}api-${lib}.ts`],
      [`${lib}-s4`, s4],
    ] as const)
      rows.push(
        await bundle(name, api, tool).catch((e: Error) => ({
          tool,
          name,
          error: String(
            (e as { errors?: { text: string }[] }).errors?.[0]?.text ?? e.message,
          ).slice(0, 80),
        })),
      );
}
console.table(rows);
const types = [];
for (const lib of ["s", "valibot", "zod", "valibot-leak"]) types.push(await dts(lib));
console.log(JSON.stringify(types, null, 2));
