// Makes `src/generated-site/`: what a built site has of this fragment, so that its pages ask in SQL
// with no other server (src/api.ts `SITE_CODE`, `SITE_FILES`). Not kept in the repository; made by the
// package's build, after the engine (scripts/engine.ts), and before its tests.
//
//   sql.js            what a page imports (src/site/sql.ts)
//   engine.js         the worker it starts (src/site/engine.ts), DuckDB's code in it
//   <name>.wasm.gzip  DuckDB and its extensions: 10 MB instead of 39. The end of the names is no
//                     `.gz`, which some servers take for how a file is sent, and unpack
//
// An application ships them (core.sdk `shipped`): `shipSite(<its folder>)` in its build puts them in
// `shipped/org.statewalker.sql-tables/`; or `node scripts/site.ts <its folder>`.

import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { rolldown } from "rolldown";
import { makeEngine } from "./engine.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const ENGINE = join(root, "src/generated");
const OUT = join(root, "src/generated-site");
const ID = "org.statewalker.sql-tables";

async function bundle(input: string): Promise<string> {
  const build = await rolldown({ input, platform: "browser", logLevel: "warn" });
  const { output } = await build.generate({ format: "esm", codeSplitting: false, minify: true });
  await build.close();
  return output[0].code;
}

export async function makeSite(): Promise<void> {
  await makeEngine();
  const files: Record<string, string | Uint8Array> = {
    "sql.js": await bundle(join(root, "src/site/sql.ts")),
    "engine.js": await bundle(join(root, "src/site/engine.ts")),
  };
  const engine = await readFile(join(ENGINE, "made"), "utf8");
  const made = createHash("sha256")
    .update([engine, ...Object.values(files)].join("\0"))
    .digest("hex");
  if ((await readFile(join(OUT, "made"), "utf8").catch(() => "")) === made) return;
  for (const name of (await readdir(ENGINE)).filter((f) => f.endsWith(".wasm")))
    files[`${name}.gzip`] = await promisify(gzip)(await readFile(join(ENGINE, name)), { level: 9 });
  // in a folder of its own until it is whole, as the engine is
  const at = `${OUT}.${process.pid}`;
  await mkdir(at, { recursive: true });
  try {
    for (const [name, content] of Object.entries(files)) await writeFile(join(at, name), content);
    await writeFile(join(at, "made"), made);
    await rm(OUT, { recursive: true, force: true });
    await rename(at, OUT);
  } finally {
    await rm(at, { recursive: true, force: true });
  }
}

/** Puts them among the files that the application in `folder` ships, when they are not there. */
export async function shipSite(folder: string): Promise<void> {
  await makeSite();
  const to = join(resolve(folder), "shipped", ID);
  const madeIn = (at: string) => readFile(join(at, "made"), "utf8").catch(() => "");
  if ((await madeIn(to)) === (await madeIn(OUT))) return;
  await rm(to, { recursive: true, force: true });
  await cp(OUT, to, { recursive: true });
}

if (process.argv[1] === import.meta.filename) {
  const [app] = process.argv.slice(2);
  await (app ? shipSite(app) : makeSite());
}
