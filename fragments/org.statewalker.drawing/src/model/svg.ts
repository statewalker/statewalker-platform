// The drawing as an SVG picture: what its tiles show, in one text that any browser opens.

import { kindOf, type Lines, lookOf } from "./kinds.js";
import { FAMILY, widthOf } from "./letters.js";
import { type Box, joined, type Matrix } from "./matrix.js";
import type { Op } from "./outline.js";
import { BLACK, drawnBox } from "./parts.js";
import type { Node, Scene } from "./scene.js";

const n = (v: number) => String(Number(v.toFixed(3)) + 0);
const ESCAPED: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escaped = (text: string) =>
  text
    .replace(/[&<>"]/g, (c) => ESCAPED[c] as string)
    // what no XML may hold
    // biome-ignore lint/suspicious/noControlCharactersInRegex: those are what it is about
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");

/** Of another place nothing is loaded, however it is written. */
const paint = (colour: string) => (/url\s*\(|\\/i.test(colour) ? "none" : colour);

const pathOf = (ops: readonly Op[]) =>
  ops.map(([name, ...numbers]) => name + (numbers as number[]).map(n).join(" ")).join("");
type Values = Record<string, string | number | undefined>;
const tag = (name: string, values: Values, inner?: string) => {
  const own = Object.entries(values)
    .filter(([, v]) => v !== undefined)
    .map(([key, v]) => ` ${key}="${escaped(typeof v === "number" ? n(v) : String(v))}"`)
    .join("");
  return inner === undefined ? `<${name}${own}/>` : `<${name}${own}>${inner}</${name}>`;
};
const placed = (m: Matrix) =>
  m.join() === "1,0,0,1,0,0"
    ? undefined
    : m[0] === 1 && !m[1] && !m[2] && m[3] === 1
      ? `translate(${n(m[4])} ${n(m[5])})`
      : `matrix(${m.map((v, i) => (i < 4 ? String(Number(v.toPrecision(8))) : n(v))).join(" ")})`;

function wordsOf({ lines, size, weight, height, align, width }: Lines, more: Values): string {
  const spans = lines.flatMap((line, i) => {
    const text = line.trimEnd();
    if (!text) return [];
    const long = widthOf(text, size, weight);
    const spare = width - long;
    const x = align === "center" ? spare / 2 : align === "right" ? spare : 0;
    // a page without the font keeps each line as long as it is
    const its = { x, y: (i + 0.5) * height, textLength: long, lengthAdjust: "spacingAndGlyphs" };
    return tag("tspan", its, escaped(text));
  });
  return tag(
    "text",
    {
      ...more,
      "font-family": `${FAMILY}, system-ui, sans-serif`,
      "font-size": size,
      "font-weight": weight === 600 ? 600 : undefined,
      "dominant-baseline": "central",
      "xml:space": "preserve",
    },
    spans.join(""),
  );
}

/** What `node` looks like in its own coordinates, without its name: for a file that says those itself. */
export const markupOf = (scene: Scene, node: Node): string => drawn(scene, node, [], true);

/** `bare`: see `markupOf`. */
function drawn(scene: Scene, node: Node, boxes: Box[], bare = false): string {
  if (node.hidden && !bare) return "";
  const kind = kindOf(node);
  const { width = 1, opacity, dash, ...style } = node.style ?? {};
  const [fill, stroke] = [style.fill, style.stroke].map((c) => c && paint(c));
  const own = {
    transform: bare ? undefined : placed(node.m),
    opacity: opacity === undefined || opacity === 1 ? undefined : opacity,
  };
  const title = node.name && !bare ? tag("title", {}, escaped(node.name)) : "";
  if (kind.holds) {
    const inner = scene.children(node.id).map((child) => drawn(scene, child, boxes));
    return inner.some(Boolean) ? tag("g", own, title + inner.join("")) : "";
  }
  const parts = lookOf(node);
  if (parts) return tag("g", own, title + parts.map((part) => drawn(scene, part, boxes)).join(""));
  const box = drawnBox(node, scene);
  if (!box) return "";
  boxes.push(box);
  const text = kind.text?.(node);
  if (text) return wordsOf(text, { ...own, fill: fill ?? BLACK });
  const { ops, head } = kind.draw(node, scene);
  const line = !kind.ink && stroke && stroke !== "none" && width > 0;
  const looks = {
    fill: kind.ink ? (stroke ?? BLACK) : (!kind.open && fill) || "none",
    "fill-rule": kind.simple || kind.open || kind.ink ? undefined : "evenodd",
    ...(line && {
      stroke,
      "stroke-width": width,
      "stroke-linejoin": "round",
      "stroke-linecap": "round",
      "stroke-dasharray": dash?.length ? dash.map(n).join(" ") : undefined,
    }),
  };
  const path = tag("path", { ...(!head && !title && own), d: pathOf(ops), ...looks });
  if (!head && !title) return path;
  const tip = head ? tag("path", { d: pathOf(head), fill: stroke ?? BLACK }) : "";
  return tag("g", own, title + path + tip);
}

export function svgOf(scene: Scene): string {
  const boxes: Box[] = [];
  const inner = scene
    .children(null)
    .map((node) => drawn(scene, node, boxes))
    .filter(Boolean);
  const { x, y, w, h } = boxes.length ? joined(boxes) : { x: 0, y: 0, w: 1, h: 1 };
  const values = {
    xmlns: "http://www.w3.org/2000/svg",
    viewBox: [x, y, w, h].map(n).join(" "),
    width: w,
    height: h,
  };
  return `${tag("svg", values, `\n${inner.join("\n")}\n`)}\n`;
}
