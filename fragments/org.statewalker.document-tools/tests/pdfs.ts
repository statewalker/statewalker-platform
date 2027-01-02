// What another reader (PDF.js) finds in the PDFs the tests make, and a picture for them.

import { encode } from "fast-png";
import { getDocumentProxy } from "unpdf";

/** A picture of two colours; `clear`: half of it see-through. */
export function picture(width = 40, height = 20, clear = false): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++)
    data.set(i % width < width / 2 ? [200, 30, 30, 255] : [30, 30, 200, clear ? 0 : 255], i * 4);
  return encode({ width, height, data, channels: 4 });
}

export interface Seen {
  title: string;
  /** The words of each page. */
  pages: string[];
  size: [number, number];
  outline: string[];
  /** The addresses and, for a place in the text, the number of its page. */
  links: (string | number)[];
  pictures: number;
}
interface Entry {
  title: string;
  items: Entry[];
}

export async function seenIn(bytes: Uint8Array): Promise<Seen> {
  const pdf = await getDocumentProxy(bytes.slice());
  const { info } = await pdf.getMetadata();
  const seen: Seen = {
    title: (info as { Title?: string }).Title ?? "",
    pages: [],
    size: [0, 0],
    outline: [],
    links: [],
    pictures: 0,
  };
  const list = (entries: Entry[], depth = 0) => {
    for (const { title, items } of entries) {
      seen.outline.push("  ".repeat(depth) + title);
      list(items, depth + 1);
    }
  };
  list(((await pdf.getOutline()) ?? []) as Entry[]);
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const { width, height } = page.getViewport({ scale: 1 });
    seen.size = [Math.round(width), Math.round(height)];
    const { items } = await page.getTextContent();
    const words = items.map((its) => ("str" in its ? its.str + (its.hasEOL ? " " : "") : ""));
    seen.pages.push(words.join("").replace(/\s+/g, " ").trim());
    for (const { url, dest } of await page.getAnnotations()) {
      if (url) seen.links.push(url);
      else if (dest) {
        const [at] = (await pdf.getDestination(dest)) ?? [];
        seen.links.push((await pdf.getPageIndex(at)) + 1);
      }
    }
    const { fnArray } = await page.getOperatorList();
    // paintImageXObject
    seen.pictures += fnArray.filter((its: number) => its === 85).length;
  }
  return seen;
}
