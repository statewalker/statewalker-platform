// A picture of a signature put on a page: a file of the person's, or lines drawn by hand over the
// page in the viewer. It is a picture, and proves nothing by itself: no digital signature.

import { concatTransformationMatrix, PDFArray, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import { over } from "./forms.js";
import { type Area, type Corner, Refused, type Stroke, type Task } from "./job.js";
import { embedded } from "./pictures.js";
import type { Source } from "./source.js";

type Matrix = [number, number, number, number, number, number];
const name = (text: string) => PDFName.of(text);

/** How thick a pen is, in points, and its ink. */
const PEN = 1.6;
const INK = "0.05 0.1 0.45";
/** From the edges of a page, in points. */
const MARGIN = 36;

/** A page as it is shown: its size, and what takes a place on it, in points from its upper left
 * corner, to the page's own units. */
export function shownPage(
  source: Source,
  at: number,
): { width: number; height: number; to: Matrix } {
  const page = source.document.getPage(at);
  const media = boxOf(source, at, "MediaBox") ?? [0, 0, 612, 792];
  const crop = boxOf(source, at, "CropBox") ?? media;
  const left = Math.max(media[0], crop[0]);
  const bottom = Math.max(media[1], crop[1]);
  const right = Math.min(media[2], crop[2]);
  const top = Math.min(media[3], crop[3]);
  const [wide, tall] = [right - left, top - bottom];
  const unit = source.context.lookup(page.node.get(name("UserUnit")));
  const by = unit instanceof PDFNumber && unit.asNumber() > 0 ? unit.asNumber() : 1;
  const one = 1 / by;
  const turn = ((source.turnOf(at) % 360) + 360) % 360;
  const size =
    turn % 180 ? { width: tall * by, height: wide * by } : { width: wide * by, height: tall * by };
  const to: Matrix =
    turn === 90
      ? [0, one, one, 0, left, bottom]
      : turn === 180
        ? [-one, 0, 0, one, right, bottom]
        : turn === 270
          ? [0, -one, -one, 0, right, top]
          : [one, 0, 0, -one, left, top];
  return { ...size, to };
}

function boxOf(source: Source, at: number, key: string) {
  const box = source.context.lookup(source.pages[at]?.inherited.get(name(key)));
  if (!(box instanceof PDFArray) || box.size() !== 4) return undefined;
  const all = box.asArray().map((each) => {
    const its = source.context.lookup(each);
    return its instanceof PDFNumber ? its.asNumber() : Number.NaN;
  });
  const [a = 0, b = 0, c = 0, d = 0] = all;
  if (all.some(Number.isNaN) || a === c || b === d) return undefined;
  return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)] as const;
}

const cm = (m: readonly number[]) => concatTransformationMatrix(...(m as Matrix)).toString();
const PLACES: Record<Corner, [number, number]> = {
  "top-left": [0, 0],
  top: [0.5, 0],
  "top-right": [1, 0],
  left: [0, 0.5],
  middle: [0.5, 0.5],
  right: [1, 0.5],
  "bottom-left": [0, 1],
  bottom: [0.5, 1],
  "bottom-right": [1, 1],
};

/** Puts the picture, or the lines, on the page. */
export async function stamp(
  source: Source,
  { area, corner, page, width, strokes }: Extract<Task, { do: "stamp" }>,
  picture: Uint8Array | undefined,
): Promise<void> {
  const count = source.pages.length;
  const pageOf = (page: number) => {
    if (page < 1 || page > count) throw new Refused("no-page", { page: String(page), count });
    return page - 1;
  };
  if (strokes) {
    const on = new Map<number, Stroke[]>();
    for (const stroke of strokes) on.set(stroke.page, [...(on.get(stroke.page) ?? []), stroke]);
    for (const [page, its] of on) {
      const at = pageOf(page);
      const lines = its.map(({ points }) => line(points));
      over(
        source,
        at,
        `q ${cm(shownPage(source, at).to)}\n${INK} RG ${PEN} w 1 J 1 j\n${lines.join("\n")}\nQ`,
      );
    }
    return;
  }
  if (!picture) throw new Refused("bad-picture");
  const at = pageOf(area?.page ?? page ?? count);
  const shown = shownPage(source, at);
  const its = await embedded(source.document, picture);
  const box = area ?? placed(shown, its, width, corner);
  // as large as it fits in the area, in its middle
  const scale = Math.min(box.width / its.width, box.height / its.height);
  const [wide, tall] = [its.width * scale, its.height * scale];
  const x = box.left + (box.width - wide) / 2;
  const y = box.top + (box.height - tall) / 2;
  const key = source.document.getPage(at).node.newXObject("Signature", its.ref);
  // a picture stands on its lower left corner
  const place = [wide, 0, 0, -tall, x, y + tall];
  over(source, at, `q ${cm(shown.to)}\n${cm(place)}\n${cm(its.laid)}\n${key.asString()} Do Q`);
}

function placed(
  shown: { width: number; height: number },
  its: { width: number; height: number },
  width: number,
  corner: Corner,
): Omit<Area, "page"> {
  const margin = Math.min(MARGIN, shown.width / 20, shown.height / 20);
  const [most, high] = [shown.width - 2 * margin, shown.height - 2 * margin];
  const wide = Math.min(width, most, (high * its.width) / its.height);
  const tall = (wide * its.height) / its.width;
  const [x, y] = PLACES[corner];
  return {
    left: margin + (most - wide) * x,
    top: margin + (high - tall) * y,
    width: wide,
    height: tall,
  };
}

const short = (n: number) => String(Math.round(n * 100) / 100);
/** A line by hand, smooth: each point is a bend between the middles of two parts. */
export function line(points: readonly number[]): string {
  const all = Array.from(
    { length: points.length / 2 },
    (_, i) => [points[2 * i] as number, points[2 * i + 1] as number] as const,
  );
  const [first] = all;
  if (!first) return "";
  const say = (...its: readonly (readonly [number, number])[]) => its.flat().map(short).join(" ");
  // a dot is a line of no length, with a round end
  if (all.length === 1) return `${say(first)} m ${say(first)} l S`;
  const made = [`${say(first)} m`];
  let from = first;
  for (let i = 1; i < all.length - 1; i++) {
    const [at, next] = [all[i] as [number, number], all[i + 1] as [number, number]];
    const to = [(at[0] + next[0]) / 2, (at[1] + next[1]) / 2] as const;
    const near = (p: readonly [number, number]) =>
      [p[0] + ((at[0] - p[0]) * 2) / 3, p[1] + ((at[1] - p[1]) * 2) / 3] as const;
    made.push(`${say(near(from), near(to), to)} c`);
    from = to;
  }
  made.push(`${say(all.at(-1) as [number, number])} l S`);
  return made.join("\n");
}
