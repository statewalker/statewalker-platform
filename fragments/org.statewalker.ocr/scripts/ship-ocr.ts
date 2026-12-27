// Puts Tesseract and its languages among the files an application ships for this fragment
// (`<application>/shipped/org.statewalker.ocr/`), from where its builds take them to every host.
// Run once, before the application is built or served:
//
//   node scripts/ship-ocr.ts <the application's folder> [language…]
//
// Languages by Tesseract's names, English (eng) when none is given. The more there are, the longer
// the first page of each file takes: it is read in each, and the best kept. They are downloaded at
// one version and checked, here and never at run time.
// OCR_MODELS=<folder> takes the `<language>.traineddata` files from there instead.

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

const ID = "org.statewalker.ocr";
/** Tesseract's own models, the fast ones; Apache-2.0 license. */
const VERSION = "4.1.0";
const MODELS = `https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/${VERSION}`;
const SHA256: Record<string, string> = {
  deu: "19d219bbb6672c869d20a9636c6816a81eb9a71796cb93ebe0cb1530e2cdb22d",
  eng: "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2",
  fra: "ced037562e8c80c13122dece28dd477d399af80911a28791a66a63ac1e3445ca",
  ita: "b8f89e1e785118dac4d51ae042c029a64edb5c3ee42ef73027a6d412748d8827",
  nld: "ced0e5e046a84c908a6aa7accbef9a232c4a5d9a8276691b81c6ee64d02963f6",
  pol: "c4476cdbc0e33d898d32345122b7be1cbf85ace15f920f06c7714756e1ef79b2",
  por: "c4932b937207a9514b7514d518b931a99938c02a28a5a5a553f8599ed58b7deb",
  rus: "e16e5e036cce1d9ec2b00063cf8b54472625b9e14d893a169e2b0dedeb4df225",
  spa: "6f2e04d02774a18f01bed44b1111f2cd7f3ba7ac9dc4373cd3f898a40ea6b464",
  ukr: "d59e53e2bded32f4445f124b4b00240fcac7e8044c003ab822ccb94f0b3db59b",
};

const [app, ...asked] = process.argv.slice(2);
if (!app) throw new Error("usage: ship-ocr <the application's folder> [language…]");
const languages = [...new Set(asked.length ? asked : ["eng"])];
const out = join(resolve(app), "shipped", ID);

/** The file at `url`; asked for again, a little later each time and for about two minutes in
 * all, when its server is busy or away. */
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

async function model(language: string): Promise<Uint8Array> {
  const expected = SHA256[language];
  if (!expected)
    throw new Error(`No language "${language}": one of ${Object.keys(SHA256).join(", ")}`);
  const file = `${language}.traineddata`;
  let bytes: Uint8Array;
  if (process.env.OCR_MODELS) bytes = await readFile(join(process.env.OCR_MODELS, file));
  else {
    bytes = await download(`${MODELS}/${file}`);
  }
  const sum = createHash("sha256").update(bytes).digest("hex");
  if (sum !== expected) throw new Error(`${file} is not the model of ${VERSION}: sha256 ${sum}`);
  return bytes;
}

const files = new Map<string, Uint8Array | string>();
for (const language of languages) files.set(`${language}.traineddata`, await model(language));
const tesseract = dirname(createRequire(import.meta.url).resolve("tesseract-wasm"));
files.set("tesseract-core.wasm", await readFile(join(tesseract, "tesseract-core.wasm")));
files.set("manifest.json", JSON.stringify({ version: VERSION, languages }));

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
console.log(`${languages.join(", ")}: ${(total / 1e6).toFixed(1)} MB in ${out}`);
