// node scripts/record-letters.ts: the widths of the font's letters as a browser draws them, into
// src/model/letters.json. Run it again when the page's font (@fontsource-variable/geist) changes.

import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const here = import.meta.dirname;
const require = createRequire(import.meta.url);
const { chromium } = createRequire("/")("playwright");
const fonts = join(require.resolve("@fontsource-variable/geist/package.json"), "..", "files");
const FILES = ["latin", "latin-ext", "cyrillic"].map((set) =>
  readFileSync(join(fonts, `geist-${set}-wght-normal.woff2`)).toString("base64"),
);

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const recorded = await page.evaluate(async (files: string[]) => {
    const letters = [];
    // Latin and Cyrillic
    for (let c = 0x20; c < 0x530; c++)
      if (c < 0x180 || c >= 0x400) letters.push(String.fromCodePoint(c));
    letters.push(..."–—‘’‚“”„†‡•…‰‹›€№™−≈≠≤≥←↑→↓");
    // each file has some of the letters: one that is in none is as wide as in the browser's own font
    const faces = await Promise.all(
      files.map((data, i) =>
        new FontFace(`G${i}`, `url(data:font/woff2;base64,${data})`, { weight: "100 900" }).load(),
      ),
    );
    for (const face of faces) (document as never as { fonts: Set<FontFace> }).fonts.add(face);
    const pen = new OffscreenCanvas(1, 1).getContext("2d") as OffscreenCanvasRenderingContext2D;
    const out: Record<string, unknown> = {};
    for (const weight of [400, 600]) {
      const width = (text: string, over: string) => {
        pen.font = `${weight} 1000px G0, G1, G2, ${over}`;
        return pen.measureText(text).width;
      };
      // a letter that no file has changes with the font behind them
      const own = letters.filter(
        (l) => !/\p{C}/u.test(l) && width(l, "serif") === width(l, "monospace"),
      );
      const widths: Record<string, number> = {};
      for (const l of own) widths[l] = Math.round(width(l, "serif") * 10) / 10;
      const pairs: Record<string, Record<string, string>> = {};
      for (const a of own)
        for (const b of own) {
          const more = Math.round(
            width(a + b, "serif") - (widths[a] as number) - (widths[b] as number),
          );
          // less than a tenth of a pixel in a text of 20
          if (Math.abs(more) < 5) continue;
          pairs[a] ??= {};
          pairs[a][more] = (pairs[a][more] ?? "") + b;
        }
      out[weight] = { widths, pairs };
    }
    return out;
  }, FILES);
  writeFileSync(join(here, "../src/model/letters.json"), `${JSON.stringify(recorded)}\n`);
  for (const [weight, { widths }] of Object.entries(recorded as Record<string, { widths: object }>))
    console.log(weight, Object.keys(widths).length, "letters");
} finally {
  await browser.close();
}
