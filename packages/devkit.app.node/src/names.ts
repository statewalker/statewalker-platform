// The names of a built page's chunks, made to follow what is in them to the end. The bundler names a
// chunk by its code, but a worker or a file the chunk starts (`urlsBeside`, urls.ts) gets into that
// code after the name was given: a changed worker would leave it its name, and a browser that keeps
// it, as its name lets it, would start the old worker, or one that is no more.

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const STARTED = /new URL\("(?:[^"]*\/)?chunks\/([^"/]+)"\s*,\s*import\.meta\.url\)/g;
const HASHED = /^(.*-)[\w-]{8}\.js$/;

/** Gives the chunks of `out` that start another built file, and all that name them, a name that
 * changes with any of those files. */
export function nameByContent(out: string): void {
  if (!existsSync(join(out, "chunks"))) return;
  const code = new Map(
    (readdirSync(out, { recursive: true, encoding: "utf8" }) as string[])
      .filter((file) => file.endsWith(".js"))
      .map((file) => [file, readFileSync(join(out, file), "utf8")] as const),
  );
  const isChunk = (file: string) => file === join("chunks", basename(file)) && HASHED.test(file);
  const started = new Set<string>();
  const found: string[] = [];
  for (const [file, text] of code) {
    const names = [...text.matchAll(STARTED)].map((m) => m[1] as string);
    for (const name of names) started.add(name);
    if (names.length && isChunk(file)) found.push(basename(file));
  }
  if (!found.length) return;
  // the names so far tell what is in each of them but for what changes here
  const all = [...started].sort().join("\n");
  const renamed = new Map<string, string>();
  for (const name of found) {
    // the list grows while it is read: whoever names a renamed chunk has another content too
    if (renamed.has(name)) continue;
    const hash = createHash("sha256").update(`${name}\n${all}`).digest("hex").slice(0, 8);
    renamed.set(
      name,
      name.replace(HASHED, (_all, stem: string) => `${stem}${hash}.js`),
    );
    for (const [file, text] of code)
      if (isChunk(file) && text.includes(name)) found.push(basename(file));
  }
  const names = new RegExp(
    [...renamed.keys()].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
    "g",
  );
  for (const [file, text] of code) {
    const now = text.replace(names, (name) => renamed.get(name) as string);
    if (now !== text) writeFileSync(join(out, file), now);
  }
  for (const [name, to] of renamed) renameSync(join(out, "chunks", name), join(out, "chunks", to));
}
