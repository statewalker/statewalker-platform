// Puts a speech model and ONNX Runtime among the files an application ships for this fragment
// (`<application>/shipped/org.statewalker.transcripts/`), from where its builds take them to every
// host. Run once, before the application is built or served:
//
//   node scripts/ship-speech.ts <the application's folder> [tiny | base | small]
//
// `base` when none is named. They are downloaded at one version and checked, here and never at run
// time. SPEECH_MODELS=<folder> takes `<model>/vocab.json` and `<model>/onnx/*.onnx` from there instead.

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import type { Manifest, Part } from "../src/limits.js";

const ID = "org.statewalker.transcripts";
const WORDS = "50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a";
/** OpenAI's Whisper, in numbers of 8 bits; Apache-2.0 license. */
const MODELS: Record<string, { version: string; encoder: string; decoder: string }> = {
  tiny: {
    version: "ff4177021cc41f7db950912b73ea4fdf7d01d8e7",
    encoder: "03ff3c99ce804f79a42afd6212c9492eb75e55625926de66f8fc192e9567d336",
    decoder: "25e807a962b6349356d0ea5d0dfe530b7e5bf0e2a484aeca0359d03143faddd3",
  },
  base: {
    version: "27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c",
    encoder: "ca6177401f86a2c6b4dc5f7fc02fbca680678906bd0c22f6d89f0b80f124253f",
    decoder: "fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b",
  },
  small: {
    version: "36050c46d777d46dc4b5f43f6d90574fc38f8732",
    encoder: "2601c9eb2d345c5916d4576d36f663a7c96589740fb2273828c48c3fc2c7db75",
    decoder: "ec07c3cbb64172c39791e26ee870a65ac22b458c36722bfe2776b3dbf741e0c9",
  },
};
/** No host ships a file of more than 25 MB, and none passes more than 32 in one call. */
const PART = 20_000_000;

const [app, name = "base"] = process.argv.slice(2);
const its = MODELS[name];
if (!app || !its)
  throw new Error(
    `usage: ship-speech <the application's folder> [${Object.keys(MODELS).join(" | ")}]`,
  );
const out = join(resolve(app), "shipped", ID);

/** The file at `url`; asked for again, a little later each time and for about two minutes in all,
 * when its server is busy or away. */
async function download(url: string, tries = 8): Promise<Uint8Array> {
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

async function checked(file: string, expected: string): Promise<Uint8Array> {
  const from = process.env.SPEECH_MODELS;
  const bytes = from
    ? await readFile(join(from, name, file))
    : await download(
        `https://huggingface.co/onnx-community/whisper-${name}/resolve/${its?.version}/${file}`,
      );
  const sum = createHash("sha256").update(bytes).digest("hex");
  if (sum !== expected) throw new Error(`${file} is not that of ${its?.version}: sha256 ${sum}`);
  return bytes;
}

const files = new Map<string, Uint8Array | string>();
const inParts = (file: string, bytes: Uint8Array): Part[] => {
  const parts: Part[] = [];
  for (let at = 0; at < bytes.length; at += PART) {
    const part = bytes.subarray(at, at + PART);
    const its = `${file}-${parts.length + 1}.bin`;
    files.set(its, part);
    parts.push({ file: its, size: part.length });
  }
  return parts;
};
const runtime = createRequire(import.meta.url).resolve(
  "onnxruntime-web/ort-wasm-simd-threaded.wasm",
);
files.set("ort.wasm", await readFile(runtime));
files.set("words.json", await checked("vocab.json", WORDS));
const manifest: Manifest = {
  model: `whisper-${name}-${its.version.slice(0, 8)}`,
  runtime: "ort.wasm",
  encoder: inParts("encoder", await checked("onnx/encoder_model_int8.onnx", its.encoder)),
  decoder: inParts("decoder", await checked("onnx/decoder_model_merged_int8.onnx", its.decoder)),
  words: "words.json",
};
files.set("manifest.json", JSON.stringify(manifest));

// whole or not at all: a build never takes half of it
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
console.log(`Whisper ${name}: ${(total / 1e6).toFixed(1)} MB in ${out}`);
