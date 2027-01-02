// The pictures of a PDF's page as PDF.js decodes them: a black and white scan takes a bit a pixel
// there, and only its gray copy is made (unpdf's own `extractImages` makes four bytes a pixel of
// each first).

import { type getDocumentProxy, getResolvedPDFJS } from "unpdf";
import type { Limits } from "./limits.js";
import { type Gray, grayFrom, grayFromBits } from "./pixels.js";
import { type Matrix, times } from "./places.js";

type Pdf = Awaited<ReturnType<typeof getDocumentProxy>>;
/** What PDF.js gives for a picture: `kind` 1: a bit a pixel; 2: RGB; 3: RGBA. */
interface Decoded {
  width: number;
  height: number;
  kind?: number;
  data?: Uint8Array | Uint8ClampedArray | string;
}
/** A picture of a page, and where it stands there, in the page's own units. */
export interface PagePicture {
  gray: Gray;
  place: Matrix;
}
/** With the box it fills. */
interface Placed extends PagePicture {
  left: number;
  bottom: number;
  top: number;
}

function grayOf({ data, width, height, kind }: Decoded, mask: boolean): Gray | undefined {
  if (!data || typeof data === "string") return undefined;
  if (kind === 2 || kind === 3) return grayFrom(data, width, height, kind + 1);
  // a mask paints where its bit is 0: black on white, as the grays of a bit are
  return mask || kind === 1 ? grayFromBits(data, width, height) : undefined;
}

/** The pictures of page `n`, from its top down, those one below the other put together: a scanner
 * may store a page in strips. Together they have at most `pixels`; icons and lines, too small to
 * hold text, are left out. */
export async function picturesOf(
  pdf: Pdf,
  n: number,
  { pixels, smallest }: Limits,
): Promise<PagePicture[]> {
  const { OPS } = await getResolvedPDFJS();
  const page = await pdf.getPage(n);
  try {
    const { fnArray, argsArray } = await page.getOperatorList();
    const objectOf = (id: string) =>
      new Promise<Decoded | null>((resolve) =>
        (id.startsWith("g_") ? page.commonObjs : page.objs).get(id, resolve),
      );
    const found: Placed[] = [];
    const seen = new Set<string>();
    let room = pixels;
    const stack: Matrix[] = [];
    let at: Matrix = [1, 0, 0, 1, 0, 0];
    for (const [i, fn] of fnArray.entries()) {
      const args = argsArray[i];
      if (fn === OPS.save) stack.push(at);
      else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) at = stack.pop() ?? at;
      else if (fn === OPS.transform) at = times(at, args as Matrix);
      else if (fn === OPS.paintFormXObjectBegin) {
        stack.push(at);
        if (args[0]) at = times(at, [...args[0]] as Matrix);
      }
      const mask = fn === OPS.paintImageMaskXObject;
      if (!mask && fn !== OPS.paintImageXObject && fn !== OPS.paintInlineImageXObject) continue;
      const its = args[0] as string | Decoded;
      const id = typeof its === "string" ? its : typeof its.data === "string" ? its.data : "";
      // a picture painted again says nothing new
      if (id && seen.has(id)) continue;
      seen.add(id);
      const image = id ? await objectOf(id) : (its as Decoded);
      if (!image || image.width * image.height > room) continue;
      const gray = grayOf(image, mask);
      if (!gray) continue;
      room -= gray.data.length;
      const [a, b, c, d, e, f] = at;
      const xs = [e, e + a, e + c, e + a + c];
      const ys = [f, f + b, f + d, f + b + d];
      found.push({
        gray,
        place: at,
        left: Math.min(...xs),
        bottom: Math.min(...ys),
        top: Math.max(...ys),
      });
    }
    found.sort((a, b) => b.top - a.top);
    const pictures: PagePicture[] = [];
    let before: Placed | undefined;
    for (const each of found) {
      const last = pictures.at(-1);
      const { gray } = each;
      const strip =
        last &&
        before &&
        last.gray.width === gray.width &&
        Math.abs(before.left - each.left) < 1 &&
        Math.abs(before.bottom - each.top) < 1;
      if (strip) {
        const { width, height, data: above } = last.gray;
        const data = new Uint8Array(above.length + gray.data.length);
        data.set(above);
        data.set(gray.data, above.length);
        const [a, b, c, d] = last.place;
        const [, , c2, d2, e, f] = each.place;
        pictures[pictures.length - 1] = {
          gray: { width, height: height + gray.height, data },
          // it stands on the lower one, and is as high as both
          place: [a, b, c + c2, d + d2, e, f],
        };
      } else pictures.push({ gray, place: each.place });
      before = each;
    }
    return pictures.filter(({ gray }) => gray.width >= smallest && gray.height >= smallest);
  } finally {
    page.cleanup();
  }
}
