// Puts PDFium among the files an application ships for this fragment
// (`<application>/shipped/org.statewalker.pdf-tools/`), from where its builds take it to every host:
// `shipPdfium(<its folder>)` in the application's build, or `node scripts/ship-pdfium.ts <its folder>`.
// Without it the fragment makes no pictures of pages, and does the rest.

import { copyFile, mkdir, rename, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

const ID = "org.statewalker.pdf-tools";
const FILE = "pdfium.wasm";

export async function shipPdfium(folder: string): Promise<void> {
  const from = join(dirname(createRequire(import.meta.url).resolve("@embedpdf/pdfium")), FILE);
  const to = join(resolve(folder), "shipped", ID, FILE);
  const sizeOf = (path: string) =>
    stat(path)
      .then((s) => s.size)
      .catch(() => -1);
  if ((await sizeOf(from)) === (await sizeOf(to))) return;
  await mkdir(dirname(to), { recursive: true });
  // whole or not at all: a build never takes half of it
  await copyFile(from, `${to}.making`);
  await rename(`${to}.making`, to);
}

if (process.argv[1] === import.meta.filename) {
  const [app] = process.argv.slice(2);
  if (!app) throw new Error("usage: ship-pdfium <the application's folder>");
  await shipPdfium(app);
}
