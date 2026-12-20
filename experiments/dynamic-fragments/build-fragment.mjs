// Builds one fragment ALONE, as ESM archives that hosts load at run time: its runtime half
// (`index.ts`: the definition, commands, views, server half, Workflow) and its client half
// (`client.ts`), each one file. Every bare import (`@statewalker/*`, React, shared libraries)
// stays external: the host resolves it to its own single copy.
//
//   node build-fragment.mjs <fragment dir> <out dir>
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { rolldown } from "rolldown";

const [dir, out] = process.argv.slice(2).map((p) => resolve(p));
const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
await mkdir(out, { recursive: true });
const external = (id) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("\0");

const files = {};
for (const [half, entry] of [
  ["runtime", "src/index.ts"],
  ["client", "src/client.ts"],
]) {
  const bundle = await rolldown({ input: join(dir, entry), external, platform: "neutral" });
  const { output } = await bundle.generate({ format: "esm" });
  const code = output[0].code;
  const hash = createHash("sha256").update(code).digest("hex").slice(0, 16);
  const file = `${half}.${hash}.js`;
  await writeFile(join(out, file), code);
  files[half] = { file, hash, imports: output[0].imports };
}
// what a catalog needs before it loads the code (plan C's generated fragment.json would add the
// commands, menus and settings here)
const def = (await import(join(out, files.runtime.file))).default;
const manifest = { id: def.id, version: def.version, package: pkg.name, ...files };
await writeFile(join(out, "fragment.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify(manifest, null, 2));
