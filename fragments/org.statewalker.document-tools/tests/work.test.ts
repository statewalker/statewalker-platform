// What the Worker makes of a text: pages that another reader (PDF.js) finds the words, the links, the
// bookmarks and the pictures in.

import { createRequire } from "node:module";
import { expect, test } from "vitest";
import { files, letters, monoLetters } from "../src/generated/fonts.js";
import type { Task } from "../src/job.js";
import { LIMITS } from "../src/limits.js";
import { pictureOf } from "../src/pictures.js";
import { type PdfMake, work } from "../src/work.js";
import { picture, seenIn } from "./pdfs.js";

const pdfMake = createRequire(import.meta.url)("pdfmake/build/pdfmake.js") as PdfMake;

async function made(
  text: string,
  task: Partial<Task> = {},
  pictures: Uint8Array[] = [],
  limits = LIMITS,
) {
  const all = [new TextEncoder().encode(text), ...pictures];
  let its: { bytes: Uint8Array; pages: number; left: string[] } | undefined;
  await work(
    { title: "file", paper: "a4", chapters: false, pictures: [], ...task },
    async (i) => all[i] as Uint8Array,
    limits,
    async (piece) => {
      its = piece;
    },
    { pdfMake, fonts: { files, letters, monoLetters } },
  );
  if (!its) throw new Error("nothing was made");
  return { ...its, seen: await seenIn(its.bytes) };
}

test("words in their order, links, bookmarks and the title", async () => {
  const { seen, pages, left } = await made(`---
draft: true
---
# The *stove*

Words that are **bold**, _slanted_, \`code()\` and ~~gone~~.
See [a page](https://example.org/a), [the prices](#prices), [nowhere](#none) and [a file](b.md).

> Said by another

1. First
   - inside
2. Second

- [x] done

## Prices

| Item | Price |
| --- | ---: |
| Brick | 1 200 |

### Under it

\`\`\`ts
if (a) {
  b();
}
\`\`\`

<!-- not said --><p>In <b>HTML</b> &amp; more</p>

> [!NOTE]
> Take care
`);
  expect([pages, left, seen.title]).toEqual([1, [], "The stove"]);
  expect(seen.size).toEqual([595, 842]);
  expect(seen.pages[0]).toBe(
    "The stove Words that are bold, slanted, code() and gone. See a page, the prices, nowhere and a file. Said by another 1. First – inside 2. Second done Prices Item Price Brick 1 200 Under it if (a) { b(); } In HTML & more Take care",
  );
  expect(seen.outline).toEqual(["The stove", "  Prices", "    Under it"]);
  expect(seen.links).toEqual(["https://example.org/a", 1, 1]);
});

test("a long table repeats its head, and a wide one stays on the page", async () => {
  const row = (n: number) => `| ${n} | ${"words ".repeat(12)}| ${n * 3} |`;
  const long = await made(
    [
      "| No | What | Price |",
      "| - | - | - |",
      ...Array.from({ length: 120 }, (_, i) => row(i)),
    ].join("\n"),
  );
  expect(long.pages).toBeGreaterThan(2);
  for (const page of long.seen.pages) expect(page).toMatch(/^No What Price/);
  for (let i = 0; i < 120; i++)
    expect(long.seen.pages.filter((p) => p.includes(` ${i} words`))).toHaveLength(1);

  const cells = (say: (i: number) => string) =>
    `|${Array.from({ length: 20 }, (_, i) => say(i)).join("|")}|`;
  const wide = await made(
    [cells((i) => `c${i}`), cells(() => "-"), cells(() => "value")].join("\n"),
  );
  expect(wide.pages).toBe(1);
  expect(wide.seen.pages[0]?.replace(/ /g, "")).toContain("value".repeat(20));
  expect(await widest(wide.bytes)).toBeLessThan(595);
});
/** Where the last letters end, to the right. */
async function widest(bytes: Uint8Array) {
  const { getDocumentProxy } = await import("unpdf");
  const page = await (await getDocumentProxy(bytes.slice())).getPage(1);
  const { items } = await page.getTextContent();
  return Math.max(...items.map((its) => ("str" in its ? its.transform[4] + its.width : 0)));
}

test("Greek and Cyrillic are written, and letters the font lacks are named", async () => {
  const { seen, left } = await made("# Отчёт: Ελληνικά\n\nžluťoučký, 5 € → `a → b` 🎉 日本");
  expect(seen.title).toBe("Отчёт: Ελληνικά");
  expect(seen.pages[0]).toContain("žluťoučký, 5 € -> a -> b");
  expect(left).toEqual(["letters that the font lacks: 🎉 日 本"]);
});

test("pictures are drawn; one that is missing or can't be read is named, and the rest is made", async () => {
  const good = picture();
  const text =
    "![a](a.png) between ![b](b.png)\n\n![c](c.png)\n\n![d](d.png)\n\n![none](e.png)\n\nend";
  const { seen, left } = await made(text, { pictures: ["a.png", "b.png", "c.png", "d.png"] }, [
    good,
    picture(30, 30, true),
    good.slice(0, good.length - 30),
    new TextEncoder().encode("GIF89a"),
  ]);
  expect(seen.pictures).toBe(2);
  expect(seen.pages[0]).toBe("between [c] [d] [none] end");
  expect(left).toEqual([
    "the picture c.png (damaged)",
    "the picture d.png (not a PNG or JPEG)",
    "the picture e.png (not found)",
  ]);
  const small = { ...LIMITS, pixels: 100 };
  expect((await made("![a](a.png)", { pictures: ["a.png"] }, [good], small)).left).toEqual([
    "the picture a.png (too large)",
  ]);
});

test("headings may have any names, also one that another gets", async () => {
  const { seen } = await made(
    "# Example 1\n\n# Example\n\n# Example\n\n# Example 1\n\n[to](#example-2)",
  );
  expect(seen.outline).toEqual(["Example 1", "Example", "Example", "Example 1"]);
  expect(seen.links).toEqual([1]);
});

test("a photo that the camera held upright stands so", () => {
  const photo = (turn: number) =>
    Uint8Array.from([
      ...[0xff, 0xd8, 0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0],
      ...[0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0],
      ...[0, 0, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 200, 1, 144, 1, 1, 17, 0, 0xff, 0xd9],
    ]);
  expect(pictureOf(photo(1), 1e6)).toMatchObject({ width: 400, height: 200 });
  expect(pictureOf(photo(3), 1e6)).toMatchObject({ width: 400, height: 200 });
  for (const turn of [5, 6, 7, 8])
    expect(pictureOf(photo(turn), 1e6)).toMatchObject({ width: 200, height: 400 });
});

test("chapters begin on new pages, and the table of contents leads to them", async () => {
  const text = "# One\n\n[down](#same)\n\n## Same\n\nx\n\n# Two\n\n[down](#same)\n\n## Same\n\ny";
  const { seen, pages } = await made(text, { chapters: true, contents: "Inhalt", paper: "letter" });
  expect(pages).toBe(3);
  expect(seen.size).toEqual([612, 792]);
  expect(seen.pages[0]).toBe("Inhalt One 2 Same 2 Two 3 Same 3 1 / 3");
  expect(seen.pages[2]).toBe("Two down Same y 3 / 3");
  // two headings of the first level: the title is the file's name
  expect(seen.title).toBe("file");
  // each link stays in its chapter
  expect(seen.links.slice(-2)).toEqual([2, 3]);
  expect(new Set(seen.links)).toEqual(new Set([2, 3]));
});

test("an empty text is an empty page, and one too long is refused", async () => {
  const { pages, seen } = await made("\n");
  expect([pages, seen.pages]).toEqual([1, [""]]);
  await expect(made("x".repeat(LIMITS.letters + 1))).rejects.toMatchObject({ reason: "too-large" });
  // one word as long as pages, and lists as deep as they get
  const odd = await made(`${"x".repeat(20_000)}\n\n${"- ".repeat(9)}deep\n\n${"#".repeat(7)} no`);
  expect(odd.pages).toBeGreaterThan(1);
  expect(odd.seen.pages.join("").match(/x/g)).toHaveLength(20_000);
  expect(odd.seen.pages.join(" ")).toContain("deep");
});
