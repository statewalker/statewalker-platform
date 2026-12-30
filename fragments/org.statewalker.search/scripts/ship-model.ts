// Puts the model of search by meaning among the files an application ships for this fragment
// (`<application>/shipped/org.statewalker.search/model/`), from where its builds take it to every
// host (statewalker/statewalker-root#1088). Run once, before the application is built or served:
//
//   node scripts/ship-model.ts <the application's folder>
//
// The model is downloaded at one revision and checked, here and never at run time. Its table is
// cut into small files: a host that can't read a part of a file then reads little too much.
// MODEL_DIR=<folder> takes the model's three files from there instead.

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { convertModel } from "@statewalker/indexer-model2vec/convert";

const ID = "org.statewalker.search";
/** Answers best in the five languages compared (README, "Search by meaning"); MIT license. */
const MODEL = {
  name: "minishlab/blink-multilingual-64M",
  revision: "6107aafa513a61d25f7604a2f392f1c0caeca0c9",
  license: "MIT",
  files: {
    "config.json": { sha256: "38526cfc629dd36c9eec41977ff6dcbf54f6f6da65bae8921c0acdaa4f7af6de" },
    "tokenizer.json": {
      sha256: "ef35c27d219591f17dede1e0c14f4c5b9ccf5240faad4b1bb24bcbf51470b97d",
    },
    "model.safetensors": {
      sha256: "e5709f744dde2ccdff6799e608308765cb55f7ca9287f33f38bfe2d4a965b3d0",
    },
  },
} as const;
/** What the model reads of its table at once: on such a host, a part is then a whole file. */
const FILE_BYTES = 64 * 1024;

const app = process.argv[2];
if (!app) throw new Error("usage: ship-model <the application's folder>");
const out = join(resolve(app), "shipped", ID, "model");

async function shipped(): Promise<boolean> {
  const manifest = join(out, "manifest.json");
  if (!existsSync(manifest)) return false;
  const { name, revision } = JSON.parse(await readFile(manifest, "utf8"));
  return name === MODEL.name && revision === MODEL.revision;
}

/** The file at `url`; asked again, a few times, of a server that is busy (it limits how often one
 * address asks, and a CI's machines share theirs). */
async function download(url: string, tries = 5): Promise<Uint8Array> {
  const res = await fetch(url);
  if (res.ok) return new Uint8Array(await res.arrayBuffer());
  if (tries <= 1 || (res.status !== 429 && res.status < 500))
    throw new Error(`${url}: ${res.status} ${res.statusText}`);
  const asked = Number(res.headers.get("retry-after")) || 0;
  const seconds = Math.min(60, Math.max(asked, 5 * 2 ** (5 - tries)));
  console.log(`${url}: ${res.status}, asked again in ${seconds} s`);
  await new Promise((r) => setTimeout(r, seconds * 1000));
  return download(url, tries - 1);
}

async function read(file: keyof typeof MODEL.files): Promise<Uint8Array> {
  let bytes: Uint8Array;
  if (process.env.MODEL_DIR) bytes = await readFile(join(process.env.MODEL_DIR, file));
  else
    bytes = await download(
      `https://huggingface.co/${MODEL.name}/resolve/${MODEL.revision}/${file}`,
    );
  const sum = createHash("sha256").update(bytes).digest("hex");
  if (sum !== MODEL.files[file].sha256)
    throw new Error(`${file} is not the model's: sha256 ${sum}`);
  return bytes;
}

if (await shipped()) console.log(`${MODEL.name} is shipped already: ${out}`);
else {
  const json = async (file: "config.json" | "tokenizer.json") =>
    JSON.parse(new TextDecoder().decode(await read(file)));
  const { files } = await convertModel(
    {
      name: MODEL.name,
      revision: MODEL.revision,
      license: MODEL.license,
      config: await json("config.json"),
      tokenizer: await json("tokenizer.json"),
      safetensors: await read("model.safetensors"),
    },
    { maxFileBytes: FILE_BYTES },
  );
  // whole or not at all: a build never takes half a model
  const making = `${out}.making`;
  await rm(making, { recursive: true, force: true });
  await mkdir(making, { recursive: true });
  let total = 0;
  for (const [file, bytes] of files) {
    await writeFile(join(making, file), bytes);
    total += bytes.length;
  }
  await rm(out, { recursive: true, force: true });
  await rename(making, out);
  console.log(`${MODEL.name}: ${files.size} files, ${Math.round(total / 1e6)} MB in ${out}`);
}
