// How large the pages of a PDF show each of its pictures: what their drawings say is followed, as a
// reader does, but for anything other than pictures and the places they get.

import { PDFArray, PDFDict, PDFName, type PDFObject, PDFRawStream } from "@cantoo/pdf-lib";
import { name } from "./copy.js";
import type { Source } from "./source.js";

/** The largest place a picture gets, in points: along its rows, and along its columns. */
export interface Place {
  width: number;
  height: number;
}
/** From a drawing's units to points: a b c d (where it lies doesn't matter). */
type Turned = readonly [number, number, number, number];
/** Save, go back, units changed, a thing of the resources drawn. */
type Step = "q" | "Q" | Turned | PDFName;

/** The most steps followed in all (drawings name each other, so a few can mean very many), and how
 * deep. */
const STEPS = 2_000_000;
const DEEP = 30;

const TOKEN =
  /%[^\r\n]*|\(|<<|>>|<[^<>]*>|[[\]{}]|\/[^\0\t\n\f\r ()<>[\]{}/%]*|[^\0\t\n\f\r ()<>[\]{}/%]+/g;
const TEXT = /\\[\s\S]|[()]/g;
const END = /[\s\S]EI(?=[\0\t\n\f\r ]|$)/g;

/** The steps of a drawing that say where pictures go; undefined when it can't be followed for sure. */
function stepsIn(text: string): Step[] | undefined {
  const steps: Step[] = [];
  let operands: string[] = [];
  TOKEN.lastIndex = 0;
  for (let found = TOKEN.exec(text); found; found = TOKEN.exec(text)) {
    const [token] = found;
    if (token === "(") {
      const end = after(text, TOKEN.lastIndex);
      if (!end) return undefined;
      TOKEN.lastIndex = end;
    } else if (token === "ID") {
      // a small picture within the drawing
      END.lastIndex = TOKEN.lastIndex;
      const end = END.exec(text);
      // without a space before it, it may be a part of the picture
      if (!end || !/[\0\t\n\f\r >]/.test(end[0].charAt(0))) return undefined;
      TOKEN.lastIndex = END.lastIndex;
      operands = [];
    } else if (/^[/+\-.\d]/.test(token)) {
      operands.push(token);
      if (operands.length > 6) operands.shift();
    } else if (/^[A-Za-z'"]/.test(token)) {
      if (token === "q" || token === "Q") steps.push(token);
      else if (token === "cm" && operands.length === 6) {
        const [a = 1, b = 0, c = 0, d = 1] = operands.map(Number);
        steps.push([a, b, c, d]);
      } else if (token === "Do" && operands.length)
        steps.push(name(operands.at(-1)?.slice(1) ?? ""));
      operands = [];
    }
  }
  return steps;
}
/** The texts of a drawing, as its source has them with what stands around each: those that are drawn,
 * and those `aside`, said of a part of it; and the `pictures` that stand in it, as they are packed.
 * Undefined when it can't be followed for sure. */
export function textsOf(
  text: string,
): { drawn: string[]; aside: string[]; pictures: string[] } | undefined {
  const pictures: string[] = [];
  const drawn: string[] = [];
  const aside: string[] = [];
  let depth = 0;
  TOKEN.lastIndex = 0;
  for (let found = TOKEN.exec(text); found; found = TOKEN.exec(text)) {
    const [token] = found;
    const from = found.index;
    if (token === "<<") depth++;
    else if (token === ">>") depth--;
    else if (token === "(") {
      const end = after(text, TOKEN.lastIndex);
      if (!end) return undefined;
      TOKEN.lastIndex = end;
      (depth > 0 ? aside : drawn).push(text.slice(from, end));
    } else if (token.startsWith("<")) (depth > 0 ? aside : drawn).push(token);
    else if (token === "ID") {
      END.lastIndex = TOKEN.lastIndex;
      const end = END.exec(text);
      if (!end) return undefined;
      pictures.push(text.slice(TOKEN.lastIndex + 1, end.index));
      TOKEN.lastIndex = END.lastIndex;
    }
  }
  return { drawn, aside, pictures };
}
/** Where a text that began before `at` ends, if it does. */
function after(text: string, at: number): number | undefined {
  TEXT.lastIndex = at;
  let depth = 1;
  for (let found = TEXT.exec(text); found; found = TEXT.exec(text)) {
    if (found[0] === "(") depth++;
    else if (found[0] === ")" && !--depth) return TEXT.lastIndex;
  }
  return undefined;
}

const within = ([a, b, c, d]: Turned, [e, f, g, h]: Turned): Turned => [
  a * e + b * g,
  a * f + b * h,
  c * e + d * g,
  c * f + d * h,
];

/** The place of each picture that only pages show, themselves or by drawings they name. One that may
 * be shown by something else too (a pattern, a note, a mask) is not among them, nor is any when it
 * can't be told. `all`: every dictionary and stream of the document. */
export function shown(
  source: Source,
  all: Iterable<PDFDict | PDFRawStream>,
): Map<PDFObject, Place> {
  const places = new Map<PDFObject, Place>();
  const read = new Map<PDFRawStream, Step[] | undefined>();
  /** Those whose drawings were followed, by what has their resources. */
  const followed = new Set<PDFDict>();
  const unread = new Set<PDFDict>();
  let left = STEPS;

  const pictures = (resources: PDFDict | undefined) => source.dict(resources?.get(name("XObject")));
  const stepsOf = (stream: PDFRawStream) => {
    if (!read.has(stream)) {
      const text = source.unpacked(stream);
      read.set(stream, text === undefined ? undefined : stepsIn(text));
    }
    return read.get(stream);
  };
  const follow = (steps: Step[], resources: PDFDict | undefined, from: Turned, depth: number) => {
    const named = pictures(resources);
    let now = from;
    const kept: Turned[] = [];
    for (const step of steps) {
      if (--left < 0) return;
      if (step === "q") kept.push(now);
      else if (step === "Q") now = kept.pop() ?? now;
      else if (Array.isArray(step)) now = within(step as unknown as Turned, now);
      else {
        const its = source.context.lookup(named?.get(step as PDFName));
        if (!(its instanceof PDFRawStream)) continue;
        const kind = source.context.lookup(its.dict.get(name("Subtype")));
        if (kind === name("Image")) {
          const [a, b, c, d] = now;
          const place = places.get(its) ?? { width: 0, height: 0 };
          place.width = Math.max(place.width, Math.hypot(a, b));
          place.height = Math.max(place.height, Math.hypot(c, d));
          places.set(its, place);
        } else if (kind === name("Form")) {
          const inner = depth < DEEP ? stepsOf(its) : undefined;
          const own = source.dict(its.dict.get(name("Resources")));
          if (!inner) {
            unread.add(own ?? resources ?? its.dict);
            continue;
          }
          const [a = 1, b = 0, c = 0, d = 1] = source
            .list(its.dict.get(name("Matrix")))
            .map((n) => Number(source.context.lookup(n)?.toString()));
          followed.add(its.dict);
          follow(inner, own ?? resources, within([a, b, c, d], now), depth + 1);
        }
      }
    }
  };

  for (const { dict, inherited } of source.pages) {
    const contents = source.context.lookup(dict.get(name("Contents")));
    const resources = source.dict(inherited.get(name("Resources")));
    const parts = contents instanceof PDFArray ? source.list(contents) : [contents];
    // they are one drawing, which may be cut anywhere
    const texts = parts.map((part) => {
      const its = source.context.lookup(part);
      return its instanceof PDFRawStream ? source.unpacked(its) : "";
    });
    const steps = texts.includes(undefined) ? undefined : stepsIn(texts.join("\n"));
    if (!steps && resources) unread.add(resources);
    followed.add(dict);
    const unit = Number(source.context.lookup(dict.get(name("UserUnit")))?.toString() ?? 1) || 1;
    follow(steps ?? [], resources, [unit, 0, 0, unit], 0);
    if (left < 0) return new Map();
  }

  const others = [...unread];
  for (const each of all) {
    const dict = each instanceof PDFDict ? each : each.dict;
    // how a note looks (in each of its states), and a mask: a page may draw the same
    const looks = source.dict(dict.get(name("AP")))?.values() ?? [];
    const mask = source.dict(dict.get(name("SMask")))?.get(name("G"));
    for (const look of [...looks, ...looks.flatMap((l) => source.dict(l)?.values() ?? []), mask]) {
      const its = look && source.context.lookup(look);
      const own = its instanceof PDFRawStream && source.dict(its.dict.get(name("Resources")));
      if (own) others.push(own);
    }
    if (followed.has(dict) || dict.has(name("Kids"))) continue;
    const resources = source.dict(dict.get(name("Resources")));
    if (resources) others.push(resources);
    // it draws with the resources of whatever shows it, which is not known
    else if (dict.has(name("BBox")) && each instanceof PDFRawStream) {
      const steps = stepsOf(each);
      if (!steps || steps.some((s) => s instanceof PDFName)) return new Map();
    }
  }
  const seen = new Set<PDFDict>();
  for (let next = others.pop(); next; next = others.pop()) {
    if (seen.has(next)) continue;
    seen.add(next);
    for (const each of pictures(next)?.values() ?? []) {
      const its = source.context.lookup(each);
      if (!(its instanceof PDFRawStream)) continue;
      places.delete(its);
      const own = source.dict(its.dict.get(name("Resources")));
      if (own) others.push(own);
    }
  }
  return places;
}
