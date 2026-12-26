// The pictures of a PDF's page as PDF.js decodes them: a black and white scan takes a bit a pixel
// there, and only its gray copy is made (unpdf's own `extractImages` makes four bytes a pixel of
// each first).

import { type getDocumentProxy, getResolvedPDFJS } from "unpdf";
import type { Limits } from "./limits.js";
import { type Gray, grayFrom, grayFromBits } from "./pixels.js";

type Pdf = Awaited<ReturnType<typeof getDocumentProxy>>;
type Matrix = [number, number, number, number, number, number];
/** What PDF.js gives for a picture: `kind` 1: a bit a pixel; 2: RGB; 3: RGBA. */
interface Decoded {
  width: number;
  height: number;
  kind?: number;
  data?: Uint8Array | Uint8ClampedArray | string;
}
/** A picture and the box it fills on the page. */
interface Placed {
  gray: Gray;
  left: number;
  bottom: number;
  top: number;
}

const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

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
): Promise<Gray[]> {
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
      found.push({ gray, left: Math.min(...xs), bottom: Math.min(...ys), top: Math.max(...ys) });
    }
    found.sort((a, b) => b.top - a.top);
    const pictures: Gray[] = [];
    let before: Placed | undefined;
    for (const each of found) {
      const last = pictures.at(-1);
      const { gray } = each;
      const strip =
        last &&
        before &&
        last.width === gray.width &&
        Math.abs(before.left - each.left) < 1 &&
        Math.abs(before.bottom - each.top) < 1;
      if (strip) {
        const data = new Uint8Array(last.data.length + gray.data.length);
        data.set(last.data);
        data.set(gray.data, last.data.length);
        pictures[pictures.length - 1] = { ...last, height: last.height + gray.height, data };
      } else pictures.push(gray);
      before = each;
    }
    return pictures.filter((p) => p.width >= smallest && p.height >= smallest);
  } finally {
    page.cleanup();
  }
}
