// What a PDF holds, as PDF.js says, for prepare.ts: a process of its own for each file, as some of
// the set never end or take all memory.
//
//   node look.ts <file.pdf>   prints a `Look` as JSON

import { readFileSync } from "node:fs";
import { getDocumentProxy, getResolvedPDFJS } from "unpdf";

/** The pages looked at, from the first. */
const PAGES = 5;
/** A page with fewer letters has no text layer worth the name. */
const FEW = 20;

export interface Look {
  /** `text`: a text layer; `picture`: none, and a page with a picture; `empty`: neither. */
  group: "text" | "picture" | "empty" | "locked" | "damaged" | "endless";
  pages: number;
  /** The text of each of the first pages. */
  texts: string[];
}

async function look(path: string): Promise<Look> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(readFileSync(path)), {
      verbosity: 0,
      isOffscreenCanvasSupported: false,
      isImageDecoderSupported: false,
    });
    const { OPS } = await getResolvedPDFJS();
    const paints = [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject];
    const texts: string[] = [];
    let picture = false;
    for (let n = 1; n <= Math.min(pdf.numPages, PAGES); n++) {
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent();
      const text = items
        .map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : ""))
        .join("")
        .trim();
      texts.push(text);
      if (text.length < FEW) {
        const { fnArray } = await page.getOperatorList();
        picture ||= fnArray.some((fn: number) => paints.includes(fn));
      }
    }
    const letters = texts.reduce((n, t) => n + t.length, 0);
    const group = letters >= FEW ? "text" : picture ? "picture" : "empty";
    return { group, pages: pdf.numPages, texts };
  } catch (e) {
    const locked = (e as Error).name === "PasswordException";
    return { group: locked ? "locked" : "damaged", pages: 0, texts: [] };
  }
}

const [file] = process.argv.slice(2);
if (file && import.meta.url === new URL(process.argv[1] ?? "", "file:").href) {
  const found = JSON.stringify(await look(file));
  process.stdout.write(found, () => process.exit(0));
}
