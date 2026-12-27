// The set of PDFs that text extraction, recognition, the indexes and the search are measured on
// (run.ts), as a folder:
//
//   node tests/set/prepare.ts [--small]     # set/ or set-small/, beside this file; made once
//
//   files/<source>/<nn>/…   the PDFs of sources.ts, at most 100 in a folder
//   scans/<nn>/…            pages of those with the most text, as pictures: their text is known
//   set.json                what each file holds (`SetFile`)

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Look } from "./look.ts";
import { scanned } from "./scan.ts";
import { SMALL, SOURCES, type Source } from "./sources.ts";

const run = promisify(execFile);
const here = fileURLToPath(new URL(".", import.meta.url));
/** How long one PDF may take to be looked at, and the memory it may take (MB). */
const LOOK_MS = 20_000;
const LOOK_MB = 1500;
/** Files of so many letters are scanned, their first pages with a good part of them. */
const RICH = 1000;
const RICH_PAGE = 300;
const SCANNED_PAGES = 3;
const IN_FOLDER = 100;

export interface SetFile extends Look {
  /** In the set: "files/pdfjs/00/tracemonkey.pdf". */
  path: string;
  size: number;
  sha256: string;
  /** Of a scan: the file it was made from, and which of its pages. */
  of?: string;
  from?: number[];
}

const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

/** `work` on each item, `lanes` at a time. */
async function each<T>(items: readonly T[], lanes: number, work: (item: T) => Promise<void>) {
  const left = [...items];
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      for (let item = left.shift(); item !== undefined; item = left.shift()) await work(item);
    }),
  );
}

/** The PDFs of a source's archive, unpacked in `folder`, checked. */
async function pdfsOf(source: Source, folder: string) {
  const res = await fetch(source.url);
  if (!res.ok) throw new Error(`${source.url}: ${res.status} ${res.statusText}`);
  const archive = join(folder, `${source.name}.tar.gz`);
  await writeFile(archive, new Uint8Array(await res.arrayBuffer()));
  const out = join(folder, source.name);
  await mkdir(out);
  await run("tar", ["-xzf", archive, "-C", out], { maxBuffer: 1 << 26 });
  const files: { path: string; bytes: Uint8Array; sha256: string }[] = [];
  for (const entry of await readdir(out, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".pdf")) continue;
    const at = join(entry.parentPath, entry.name);
    const bytes = new Uint8Array(await readFile(at));
    files.push({ path: relative(out, at), bytes, sha256: sha256(bytes) });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  const digest = sha256(files.map((f) => `${f.sha256}  ${f.path}\n`).join(""));
  if (files.length !== source.count || digest !== source.digest)
    throw new Error(`${source.name} is not what it was: ${files.length} PDFs, digest ${digest}`);
  return files;
}

async function lookAt(path: string): Promise<Look> {
  try {
    const { stdout } = await run(
      process.execPath,
      [`--max-old-space-size=${LOOK_MB}`, join(here, "look.ts"), path],
      { timeout: LOOK_MS, killSignal: "SIGKILL", maxBuffer: 1 << 26 },
    );
    return JSON.parse(stdout) as Look;
  } catch {
    return { group: "endless", pages: 0, texts: [] };
  }
}

/** Whether a text is in a language that is recognized here: in Latin letters, and in words. */
const readable = (text: string) => {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const words = text.match(/(?<!\p{L})\p{Script=Latin}{3,}(?!\p{L})/gu) ?? [];
  return words.length >= 30 && words.join("").length > letters * 0.6;
};

/** Makes the set, unless it is there; answers its folder. */
export async function prepare(small = false): Promise<string> {
  const out = join(here, "set", small ? "small" : "whole");
  if (existsSync(join(out, "set.json"))) return out;
  const making = `${out}.making`;
  await rm(making, { recursive: true, force: true });
  await mkdir(join(making, "archives"), { recursive: true });
  const set: SetFile[] = [];
  for (const source of SOURCES.filter((s) => !small || SMALL.includes(s.name))) {
    const files = await pdfsOf(source, join(making, "archives"));
    const names = new Set<string>();
    for (const [i, { path, bytes, sha256 }] of files.entries()) {
      const folder = `files/${source.name}/${String(Math.floor(i / IN_FOLDER)).padStart(2, "0")}`;
      let name = basename(path);
      for (let n = 2; names.has(name); n++) name = basename(path).replace(/(\.pdf)$/i, `-${n}$1`);
      names.add(name);
      await mkdir(join(making, folder), { recursive: true });
      await writeFile(join(making, folder, name), bytes);
      const file = { path: `${folder}/${name}`, size: bytes.length, sha256 };
      set.push({ ...file, group: "empty", pages: 0, texts: [] });
    }
    console.log(`${source.name}: ${files.length} PDFs`);
  }
  await rm(join(making, "archives"), { recursive: true });
  await each(set, 4, async (file) => {
    Object.assign(file, await lookAt(join(making, file.path)));
  });
  const letters = (f: SetFile) => f.texts.reduce((n, t) => n + t.length, 0);
  const seen = new Set<string>();
  let scans = 0;
  for (const file of set.filter((f) => letters(f) >= RICH)) {
    const from = file.texts
      .flatMap((t, i) => (t.length >= RICH_PAGE && readable(t) ? [i + 1] : []))
      .slice(0, SCANNED_PAGES);
    // the same file twice is scanned once
    if (!from.length || seen.has(file.sha256)) continue;
    seen.add(file.sha256);
    const bytes = await scanned(new Uint8Array(await readFile(join(making, file.path))), from);
    if (!bytes) continue;
    const folder = `scans/${String(Math.floor(scans++ / IN_FOLDER)).padStart(2, "0")}`;
    const path = `${folder}/${file.path.split("/")[1]}-${basename(file.path)}`;
    await mkdir(join(making, folder), { recursive: true });
    await writeFile(join(making, path), bytes);
    set.push({
      path,
      size: bytes.length,
      sha256: sha256(bytes),
      group: "picture",
      pages: from.length,
      texts: from.map((n) => file.texts[n - 1] ?? ""),
      of: file.path,
      from,
    });
  }
  await writeFile(join(making, "set.json"), JSON.stringify(set));
  await rm(out, { recursive: true, force: true });
  await rename(making, out);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = await prepare(process.argv.includes("--small"));
  const set = JSON.parse(await readFile(join(out, "set.json"), "utf8")) as SetFile[];
  const groups: Record<string, number> = {};
  for (const f of set) {
    const group = f.of ? "scans made" : f.group;
    groups[group] = (groups[group] ?? 0) + 1;
  }
  console.log(out, groups, `${(set.reduce((n, f) => n + f.size, 0) / 1e6).toFixed(0)} MB`);
}
