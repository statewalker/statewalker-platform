// Makes `src/generated/`: DuckDB as WebAssembly, in the form that runs on every host of the platform: a
// page's worker, and a Durable Object on workerd and on CellB (on Node, in a browser). Not kept in the
// repository; made by the package's build and before its tests, once per version.
//
//   duckdb.js         duckdb-wasm's code, the same for all hosts, changed as told below, with the end
//                     of each extension's file, by which DuckDB knows it
//   duckdb.wasm       DuckDB, as duckdb-wasm publishes it
//   parquet.wasm …    its extensions, downloaded at one version and checked, here and never at run time
//   trampolines.wasm  see below
//
// workerd makes no WebAssembly from bytes at run time, and duckdb-wasm does so twice. For a JavaScript
// function that DuckDB calls by an address it makes a module of one function: `trampolines.wasm` has
// one for each signature there is, compiled with the rest. And it compiles an extension from what it
// downloads: here it takes the module it is given. The same change takes the network from it: every
// request it makes is answered by src/engine/realm.ts, which has the extensions and nothing else.
//
// SQL_ENGINE=<folder> takes `<name>.duckdb_extension.wasm` from there instead of downloading them.

import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("..", import.meta.url));
const OUT = join(root, "src/generated");
/** The DuckDB in duckdb-wasm's release, which the extensions are built for. */
const DUCKDB = "v2.0.0";
const EXTENSIONS: Record<string, string> = {
  parquet: "d8dc437687baa417b55a2ed4d251f6c2fe92732cc7d8f7904845b63e7627ac7b",
  excel: "ff076ea1abbf190ba6c259f726ebacc85c6c7831b68d9867280aadfde1ef8540",
  json: "0d4e36ac68c53809c27a4f1e7801142409b2735ad2f7cb7f8b09b8db8d558984",
};
const FOOTER = 534;
/** What duckdb-wasm finds around it, the same on every host, whatever is there: a worker with no
 * network, no page and no Node. */
const ALONE = `const { globalThis, XMLHttpRequest, fetch, self, process, document } = swRealm.surroundings;`;

const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

/** The file at `url`; asked for again, a little later each time, when its server is busy or away. */
async function download(url: string, tries = 7): Promise<Uint8Array> {
  for (let n = 1; ; n++) {
    let failed: Error;
    try {
      const res = await fetch(url);
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
      failed = new Error(`${url}: ${res.status} ${res.statusText}`);
      if (res.status < 500 && res.status !== 429) n = tries;
    } catch (e) {
      failed = new Error(`${url}: ${e}`, { cause: e });
    }
    if (n >= tries) throw failed;
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** (n - 1)));
  }
}

async function extension(name: string, expected: string): Promise<Uint8Array> {
  const file = `${name}.duckdb_extension.wasm`;
  const bytes = process.env.SQL_ENGINE
    ? await readFile(join(process.env.SQL_ENGINE, file))
    : await download(`https://extensions.duckdb.org/${DUCKDB}/wasm_eh/${file}`);
  if (sha256(bytes) !== expected) throw new Error(`${file} is not the one expected`);
  return bytes;
}

/** `text` with the one place where `old` stands changed; an Error when a new duckdb-wasm has none. */
function change(text: string, old: string, now: string): string {
  if (text.split(old).length !== 2) throw new Error(`duckdb-wasm has changed: no single "${old}"`);
  return text.replace(old, () => now);
}

function adapted(source: string): string {
  const start = source.indexOf("convertJsFunctionToWasm=(e,r)=>{");
  const end = source.indexOf("return o}", start);
  if (start < 0 || end < 0) throw new Error("duckdb-wasm has changed: no convertJsFunctionToWasm");
  const text = `${source.slice(0, start)}convertJsFunctionToWasm=(e,r)=>swRealm.trampoline(e,r)${source.slice(end + 9)}`;
  return change(
    // code in a text, which no extension here has, and no host lets run
    text.replace(/(?<![\w.])(?:eval|new Function)\(/g, "swRealm.refuse("),
    "loadWebAssemblyModule(o(),r,",
    "loadWebAssemblyModule(swRealm.library(e)??o(),r,",
  );
}

/** A module with, for each signature, an import `e.<signature>` exported again under that name: a
 * JavaScript function goes in, the same as a WebAssembly function comes out. */
function trampolines(signatures: string[]): Uint8Array {
  const TYPES: Record<string, number> = { i: 0x7f, p: 0x7f, j: 0x7e, f: 0x7d, d: 0x7c, e: 0x6f };
  const size = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...size(n >>> 7)]);
  const name = (text: string) => [...size(text.length), ...Buffer.from(text)];
  const section = (id: number, items: number[][]) => {
    const body = [...size(items.length), ...items.flat()];
    return [id, ...size(body.length), ...body];
  };
  const type = ([result, ...args]: string) => [
    0x60,
    ...size(args.length),
    ...args.map((a) => TYPES[a] as number),
    ...(result === "v" ? [0] : [1, TYPES[result as string] as number]),
  ];
  return Uint8Array.from([
    ...[0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00],
    ...section(1, signatures.map(type)),
    ...section(
      2,
      signatures.map((s, i) => [...name("e"), ...name(s), 0, ...size(i)]),
    ),
    ...section(
      7,
      signatures.map((s, i) => [...name(s), 0, ...size(i)]),
    ),
  ]);
}

export async function makeEngine(): Promise<void> {
  const dist = join(require.resolve("@duckdb/duckdb-wasm"), "..");
  const source = await readFile(join(dist, "duckdb-browser-blocking.mjs"), "utf8");
  const made = sha256(
    [
      source,
      await readFile(import.meta.filename, "utf8"),
      await readFile(join(root, "src/engine/realm.ts"), "utf8"),
    ].join("\0"),
  );
  if ((await readFile(join(OUT, "made"), "utf8").catch(() => "")) === made) return;
  // in a folder of its own until it is whole: two builds may run at once
  const at = `${OUT}.${process.pid}`;
  await rm(at, { recursive: true, force: true });
  await mkdir(at, { recursive: true });
  try {
    const footers: Record<string, string> = {};
    await Promise.all(
      Object.entries(EXTENSIONS).map(async ([name, expected]) => {
        const bytes = await extension(name, expected);
        footers[name] = Buffer.from(bytes.subarray(-FOOTER)).toString("base64");
        await writeFile(join(at, `${name}.wasm`), bytes);
      }),
    );
    const signatures = new Set([...source.matchAll(/\.sig\s*=\s*"([a-z]+)"/g)].map((m) => m[1]));
    await writeFile(join(at, "trampolines.wasm"), trampolines([...signatures].sort() as string[]));
    await copyFile(join(dist, "duckdb-base.wasm"), join(at, "duckdb.wasm"));
    const patched = join(at, "patched.mjs");
    await writeFile(patched, adapted(source));
    const build = await rolldown({
      input: "engine",
      platform: "browser",
      logLevel: "silent",
      plugins: [
        {
          name: "engine",
          resolveId(id) {
            if (id === "engine") return id;
            // the changed code finds its packages where the published one does
            if (/^(apache-arrow|qs)$/.test(id))
              return createRequire(join(dist, "x.js"))
                .resolve(id)
                .replace(/\.node\.js$/, ".dom.mjs");
            return null;
          },
          load: (id) =>
            id === "engine"
              ? [
                  `export * as realm from ${JSON.stringify(join(root, "src/engine/realm.ts"))};`,
                  `export { createDuckDB, BROWSER_RUNTIME, VoidLogger } from ${JSON.stringify(patched)};`,
                  `export { tableFromIPC } from "apache-arrow";`,
                  `export const footers = ${JSON.stringify(footers)};`,
                ].join("\n")
              : null,
          transform: (code, id) =>
            id === patched
              ? `import * as swRealm from ${JSON.stringify(join(root, "src/engine/realm.ts"))};\n${ALONE}\n${code}`
              : null,
        },
      ],
    });
    await build.write({
      file: join(at, "duckdb.js"),
      format: "esm",
      codeSplitting: false,
      minify: false,
    });
    await build.close();
    await rm(patched);
    await writeFile(join(at, "made"), made);
    await rm(OUT, { recursive: true, force: true });
    await rename(at, OUT);
  } catch (e) {
    await rm(at, { recursive: true, force: true });
    throw e;
  }
}

if (process.argv[1] === import.meta.filename) await makeEngine();
