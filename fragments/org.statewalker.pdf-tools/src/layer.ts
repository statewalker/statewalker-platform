// Recognized text laid over the pictures of its pages, where nobody sees it and every reader finds,
// marks and copies it.

import { type PDFRef, PDFString, toHexStringOfMinLength } from "@cantoo/pdf-lib";
import type { PlacedLine } from "@statewalker/fragment.ocr/api";
import { over } from "./forms.js";
import type { Source } from "./source.js";

/** The lines of a page, from 1, in its own units. */
export type TextOfPage = [page: number, lines: PlacedLine[]];

/** How wide the font says each of its letters is, in thousandths of its size. */
const WIDE = 500;

/** Lays the lines over their pages; answers how many pages got any. */
export function layText(source: Source, pages: readonly TextOfPage[]): number {
  const used = new Set<number>();
  const drawn: [page: number, text: string][] = [];
  for (const [page, lines] of pages) {
    const size = usual(lines);
    const text = lines.map((line) => written(line, used, size)).join("");
    if (text && page >= 1 && page <= source.pages.length) drawn.push([page - 1, text]);
  }
  if (!drawn.length) return 0;
  const font = fontOf(source, used);
  for (const [at, text] of drawn) {
    const key = source.document.getPage(at).node.newFontDictionary("Recognized", font);
    // 3: neither filled nor drawn
    over(source, at, `q BT 3 Tr ${key.asString()} 1 Tf\n${text}ET Q`);
  }
  return drawn.length;
}

const short = (n: number) => String(Number(n.toFixed(3)));

const highOf = ({ at: [, , c, d] }: PlacedLine) => Math.hypot(c, d);
/** How high most lines of a page are. */
const usual = (lines: readonly PlacedLine[]) =>
  lines
    .map(highOf)
    .sort((a, b) => a - b)
    .at((lines.length - 1) >> 1) ?? 0;
/** A recognized line is as high as its letters reach, so lines of one text differ: by less than this
 * they are of one size, and who reads the text takes none of them for a heading. */
const NEAR = 1.5;

/** A line: each word at its place, as wide as it is in the picture. */
function written(line: PlacedLine, used: Set<number>, most: number): string {
  const { at, words } = line;
  const [a, b, c, d, e, f] = at;
  const wide = Math.hypot(a, b);
  const high = highOf(line);
  const tall = high < most * NEAR && most < high * NEAR ? most : high;
  if (!(wide > 0 && high > 0) || !at.every(Number.isFinite)) return "";
  // one is as high as the line, and as much along it
  const turn = [(a * tall) / wide, (b * tall) / wide, (c * tall) / high, (d * tall) / high]
    .map(short)
    .join(" ");
  return words
    .map(([word, from, to], i) => {
      // the space between two words belongs to the first
      const text = word.normalize("NFC") + (i < words.length - 1 ? " " : "");
      const codes = Array.from({ length: text.length }, (_, n) => text.charCodeAt(n));
      for (const code of codes) used.add(code);
      const own = (word.normalize("NFC").length * WIDE * tall) / 1000;
      const scale = (100 * Math.max(0.001, to - from) * wide) / own;
      const hex = codes.map((code) => toHexStringOfMinLength(code, 4)).join("");
      return `${short(scale)} Tz ${turn} ${short(e + a * from)} ${short(f + b * from)} Tm <${hex}> Tj\n`;
    })
    .join("");
}

/** A font whose every letter is a box: each code is that of its letter, in every script. */
function fontOf(source: Source, used: ReadonlySet<number>): PDFRef {
  const { context } = source;
  const name = "AAAAAA+Recognized";
  const letter = boxes();
  const file = context.register(context.flateStream(letter, { Length1: letter.length }));
  const descriptor = context.obj({
    Type: "FontDescriptor",
    FontName: name,
    // symbolic: its codes are its own
    Flags: 4,
    FontBBox: [0, 0, WIDE, 1000],
    ItalicAngle: 0,
    Ascent: 1000,
    Descent: 0,
    CapHeight: 1000,
    StemV: 80,
    FontFile2: file,
  });
  // every code is the font's one letter
  const glyphs = new Uint8Array(2 * (Math.max(...used) + 1));
  for (let i = 1; i < glyphs.length; i += 2) glyphs[i] = 1;
  const letters = context.obj({
    Type: "Font",
    Subtype: "CIDFontType2",
    BaseFont: name,
    CIDSystemInfo: {
      // strings, as the format wants them: of names, some readers make no text at all
      Registry: PDFString.of("Adobe"),
      Ordering: PDFString.of("Identity"),
      Supplement: 0,
    },
    FontDescriptor: context.register(descriptor),
    DW: WIDE,
    CIDToGIDMap: context.register(context.flateStream(glyphs)),
  });
  return context.register(
    context.obj({
      Type: "Font",
      Subtype: "Type0",
      BaseFont: name,
      Encoding: "Identity-H",
      DescendantFonts: [context.register(letters)],
      ToUnicode: context.register(context.flateStream(unicodeOf(used))),
    }),
  );
}

/** Says that each code is its letter's: in ranges of 256, as long as one may be. */
function unicodeOf(used: ReadonlySet<number>): string {
  const rows = [...new Set([...used].map((code) => code >> 8))].sort((a, b) => a - b);
  const parts: string[] = [];
  // at most a hundred at a time
  for (let i = 0; i < rows.length; i += 100) {
    const its = rows.slice(i, i + 100).map((row) => {
      const high = toHexStringOfMinLength(row, 2);
      return `<${high}00> <${high}FF> <${high}00>`;
    });
    parts.push(`${its.length} beginbfrange\n${its.join("\n")}\nendbfrange`);
  }
  return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${parts.join("\n")}
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
}

/** A TrueType font of one letter, a box: nobody sees it, but readers mark as much as it takes. */
function boxes(): Uint8Array {
  const u16 = (...all: number[]) => all.flatMap((n) => [(n >> 8) & 255, n & 255]);
  const u32 = (...all: number[]) => all.flatMap((n) => u16(Math.floor(n / 65536), n % 65536));
  const box = [
    // one line around it: its bounds, its last corner, no instructions
    ...u16(1, 0, 0, WIDE, 1000, 3, 0),
    // four corners, each from the one before: across, then up
    ...[1, 1, 1, 1],
    ...u16(0, 0, WIDE, 0),
    ...u16(0, 1000, 0, -1000),
  ];
  const tables: [string, number[]][] = [
    ["glyf", [...box, 0, 0]],
    [
      "head",
      [
        ...u32(0x00010000, 0x00010000, 0, 0x5f0f3cf5),
        // flags; units to its size; made and changed: never
        ...u16(3, 1000),
        ...u32(0, 0, 0, 0),
        ...u16(0, 0, WIDE, 1000, 0, 8, 2, 0, 0),
      ],
    ],
    ["hhea", [...u32(0x00010000), ...u16(1000, 0, 0, WIDE, 0, 0, WIDE, 1, 0, 0, 0, 0, 0, 0, 0, 2)]],
    ["hmtx", u16(WIDE, 0, WIDE, 0)],
    // the first letter, for what is missing, has no shape; in units of two bytes
    ["loca", u16(0, 0, box.length / 2 + 1)],
    ["maxp", [...u32(0x00010000), ...u16(2, 4, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0)]],
  ];
  const sum = (bytes: number[]) => {
    let total = 0;
    for (let i = 0; i < bytes.length; i += 4)
      total =
        (total +
          ((bytes[i] ?? 0) * 2 ** 24 +
            (bytes[i + 1] ?? 0) * 65536 +
            (bytes[i + 2] ?? 0) * 256 +
            (bytes[i + 3] ?? 0))) %
        2 ** 32;
    return total;
  };
  const head = [...u32(0x00010000), ...u16(tables.length, 64, 2, tables.length * 16 - 64)];
  let at = head.length + 16 * tables.length;
  const body: number[] = [];
  for (const [tag, data] of tables) {
    head.push(...[...tag].map((c) => c.charCodeAt(0)), ...u32(sum(data), at, data.length));
    const full = [...data, ...Array((4 - (data.length % 4)) % 4).fill(0)];
    body.push(...full);
    at += full.length;
  }
  return Uint8Array.from([...head, ...body]);
}
