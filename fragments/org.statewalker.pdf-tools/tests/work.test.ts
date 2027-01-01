// What the tasks make of PDFs, as another reader sees it: pages, sizes, turns, links, bookmarks,
// forms, layers; and PDFs that are damaged, protected or made to harm.

import { deflateSync } from "node:zlib";
import { PDFDocument, PDFString } from "@cantoo/pdf-lib";
import { expect, test } from "vitest";
import type { Task } from "../src/job.js";
import { LIMITS } from "../src/limits.js";
import { work } from "../src/work.js";
import { bookmarks, hex, inside, link, name, pdf, seen, textsOf } from "./pdfs.js";

async function does(task: Task, files: Uint8Array[], limits = LIMITS) {
  const made: Uint8Array[] = [];
  const pages: string[] = [];
  const count = await work(
    task,
    files.length,
    async (i) => files[i] as Uint8Array,
    limits,
    async (piece) => {
      made[piece.part] = piece.bytes;
      pages[piece.part] = piece.pages;
    },
  );
  return { made, pages, count, one: made[0] as Uint8Array };
}

test("merged: pages in order with their sizes, links and bookmarks of each file", async () => {
  const a = await pdf("A", 3, (d, [one, two, three]) => {
    if (!one || !two || !three) return;
    link(d, one, three);
    link(d, two, one, true);
    link(d, two, "chapter");
    d.catalog.set(
      name("Names"),
      d.context.obj({
        Dests: { Names: [PDFString.of("chapter"), { D: [three.ref, name("Fit")] }] },
      }),
    );
    bookmarks(d, [
      ["Start", one],
      ["End", three],
    ]);
  });
  const b = await pdf("B", 2, (d, [one, two]) => {
    if (one && two) link(d, one, two);
  });
  const { one, count } = await does({ do: "merge", names: ["First", "Ünïcode"] }, [a, b]);
  expect(count).toBe(5);
  const { pages, outline } = await seen(one);
  expect(pages.map((p) => p.text)).toEqual(["A 1", "A 2", "A 3", "B 1", "B 2"]);
  expect(pages.map((p) => p.width)).toEqual([300, 301, 302, 300, 301]);
  expect(pages.map((p) => p.links)).toEqual([[3], [1, 3], [], [5], []]);
  expect(outline).toEqual([
    [
      "First",
      1,
      [
        ["Start", 1],
        ["End", 3],
      ],
    ],
    ["Ünïcode", 4],
  ]);
});

test("arranged: kept, reordered, repeated and turned; what is left out is gone", async () => {
  const a = await pdf("Secret", 4, (d, pages) => {
    const [one, two, three] = pages;
    if (!one || !two || !three) return;
    d.setTitle("Plan");
    link(d, one, two);
    link(d, one, three);
    bookmarks(d, [
      ["One", one],
      ["Two", two],
      ["Three", three],
    ]);
  });
  const { one } = await does(
    { do: "arrange", pages: "3, 1, 4-3", remove: "4", turn: 90, turned: "1" },
    [a],
  );
  const { pages, outline, title } = await seen(one);
  expect(pages.map((p) => [p.text, p.turn])).toEqual([
    ["Secret 3", 0],
    ["Secret 1", 90],
    ["Secret 3", 0],
  ]);
  expect(pages[1]?.links.filter(Boolean)).toEqual([1]);
  expect(outline).toEqual([
    ["One", 2],
    ["Three", 1],
  ]);
  expect(title).toBe("Plan");
  const all = await inside(one);
  expect(all).toContain(hex("Secret 3"));
  expect(all).not.toContain(hex("Secret 2"));
  expect(all).not.toContain(hex("Secret 4"));
  // turned twice is turned half
  const again = await does({ do: "arrange", turn: 90 }, [one]);
  expect((await seen(again.one)).pages.map((p) => p.turn)).toEqual([90, 180, 90]);
});

test("split: by pages, by so many, by ranges", async () => {
  const a = await pdf("A", 5);
  const each = await does({ do: "split" }, [a]);
  expect(each.pages).toEqual(["1", "2", "3", "4", "5"]);
  expect(await textsOf(each.made[4] as Uint8Array)).toEqual(["A 5"]);
  const two = await does({ do: "split", every: 2 }, [a]);
  expect(two.pages).toEqual(["1-2", "3-4", "5"]);
  const ranges = await does({ do: "split", ranges: "4-, 1, 3-2" }, [a]);
  expect(await Promise.all(ranges.made.map(textsOf))).toEqual([
    ["A 4", "A 5"],
    ["A 1"],
    ["A 3", "A 2"],
  ]);
});

test("forms go on: fields of one name are two, those of pages left out are gone", async () => {
  const form = (value: string) =>
    pdf("F", 2, (d, [one, two]) => {
      const f = d.getForm();
      const field = f.createTextField("person.name");
      field.setText(value);
      if (one) field.addToPage(one, { x: 10, y: 10, width: 100, height: 20 });
      const other = f.createTextField("person.hidden");
      other.setText(`Hidden${value}`);
      if (two) other.addToPage(two, { x: 10, y: 10, width: 100, height: 20 });
    });
  const [a, b] = [await form("Jane"), await form("Joe")];
  const merged = await does({ do: "merge", names: ["a", "b"] }, [a, b]);
  const { pages } = await seen(merged.one);
  expect(pages.map((p) => p.fields)).toEqual([
    ["person.name=Jane"],
    ["person.hidden=HiddenJane"],
    ["person 2.name=Joe"],
    ["person 2.hidden=HiddenJoe"],
  ]);
  const filled = (await PDFDocument.load(merged.one)).getForm();
  filled.getTextField("person 2.name").setText("Ann");
  const kept = await does({ do: "arrange", pages: "1" }, [a]);
  expect((await seen(kept.one)).pages[0]?.fields).toEqual(["person.name=Jane"]);
  const all = await inside(kept.one);
  expect(all).not.toContain("hidden");
  expect(all).not.toContain(hex("HiddenJane"));
  expect(all).not.toMatch(/HiddenJane/);
});

test("a hidden layer stays hidden", async () => {
  const layered = (title: string, off: boolean, base = false) =>
    pdf(title, 1, (d, [page]) => {
      const group = d.context.register(d.context.obj({ Type: "OCG", Name: PDFString.of(title) }));
      page?.node.Resources()?.set(name("Properties"), d.context.obj({ L: group }));
      d.catalog.set(
        name("OCProperties"),
        d.context.obj({
          OCGs: [group],
          D: base ? { BaseState: "OFF" } : { OFF: off ? [group] : [], Order: [group] },
        }),
      );
    });
  const files = [
    await layered("seen", false),
    await layered("off", true),
    await layered("base", false, true),
  ];
  const { one } = await does({ do: "merge", names: ["a", "b", "c"] }, files);
  const document = await PDFDocument.load(one);
  const its = document.catalog.lookup(name("OCProperties"))?.toString() ?? "";
  expect(its.match(/\/OCGs \[ (.*?) \]/)?.[1]?.split(" R").length).toBe(4);
  expect(its.match(/\/OFF \[ (.*?) \]/)?.[1]?.split(" R").length).toBe(3);
});

const reasonOf = (task: Task, files: Uint8Array[], limits = LIMITS) =>
  does(task, files, limits).then(
    () => "made",
    (e) => ({ reason: e.reason, ...(e.file === undefined ? {} : { file: e.file }), ...e.data }),
  );

test("pages that are none are refused by name", async () => {
  const a = await pdf("A", 3);
  const arrange = (pages: string) => reasonOf({ do: "arrange", pages }, [a]);
  expect(await arrange("2-9")).toEqual({ reason: "no-page", page: "9", count: 3 });
  expect(await arrange("0")).toEqual({ reason: "no-page", page: "0", count: 3 });
  for (const wrong of ["one", "1--2", "-", ", ,", "1.5"])
    expect(await arrange(wrong)).toMatchObject({ reason: "bad-pages" });
  expect(await reasonOf({ do: "arrange", remove: "1-" }, [a])).toEqual({ reason: "nothing-left" });
});

test("a damaged or protected file is named; too much is refused", async () => {
  const a = await pdf("A", 3);
  const locked = await pdf("L", 1, (d) => d.encrypt({ userPassword: "x", ownerPassword: "y" }));
  const merge = (b: Uint8Array, limits = LIMITS) =>
    reasonOf({ do: "merge", names: ["a", "b"] }, [a, b], limits);
  expect(await merge(locked)).toEqual({ reason: "protected", file: 1 });
  expect(await merge(Buffer.from("no PDF at all"))).toEqual({ reason: "damaged", file: 1 });
  expect(await merge(new Uint8Array())).toEqual({ reason: "damaged", file: 1 });
  // cut off in the middle
  expect(await merge(a.slice(0, a.length / 2))).toEqual({ reason: "damaged", file: 1 });
  expect(await merge(a, { ...LIMITS, pages: 5 })).toMatchObject({ reason: "too-large" });
  expect(await merge(a, { ...LIMITS, made: 500 })).toMatchObject({ reason: "too-large" });
  expect(await reasonOf({ do: "split" }, [a], { ...LIMITS, parts: 2 })).toEqual({
    reason: "too-large",
  });
});

/** A PDF written by hand: its objects from the first on, the first its catalog. */
const raw = (...objects: (string | Buffer)[]) =>
  new Uint8Array(
    Buffer.concat([
      Buffer.from("%PDF-1.7\n"),
      ...objects.flatMap((o, i) => [
        Buffer.from(`${i + 1} 0 obj\n`),
        Buffer.from(o as string),
        Buffer.from("\nendobj\n"),
      ]),
      Buffer.from(`trailer\n<</Root 1 0 R/Size ${objects.length + 1}>>\n%%EOF`),
    ]),
  );

test("a PDF made to harm ends soon", async () => {
  const cat = "<</Type/Catalog/Pages 2 0 R>>";
  const page = "<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]>>";
  // a tree of pages that holds itself, and one that has itself as its parent
  const loop = raw(cat, "<</Type/Pages/Kids[2 0 R 3 0 R]/Count 2/Parent 2 0 R>>", page);
  expect((await does({ do: "arrange", turn: 90 }, [loop])).count).toBe(1);
  // each node has the next twice: 2^40 pages
  const nodes = Array.from(
    { length: 40 },
    (_, i) => `<</Type/Pages/Kids[${i + 3} 0 R ${i + 3} 0 R]/Count 1>>`,
  );
  expect(await reasonOf({ do: "count" }, [raw(cat, ...nodes, page)])).toBe("made");
  // bookmarks, names and fields that go round
  const rounds = raw(
    "<</Type/Catalog/Pages 2 0 R/Outlines<</First 4 0 R>>/Names<</Dests 5 0 R>>/AcroForm<</Fields[6 0 R]>>>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]/Annots[6 0 R]>>",
    "<</Title(x)/Dest(y)/Next 4 0 R/First 4 0 R>>",
    "<</Kids[5 0 R 5 0 R]>>",
    "<</Subtype/Widget/T(f)/Parent 6 0 R/Kids[6 0 R]>>",
  );
  expect(await reasonOf({ do: "merge", names: ["a", "b"] }, [rounds, rounds])).toBe("made");
  // arrays in arrays, deeper than any stack
  const deep = raw(cat, `<</Kids${"[".repeat(200_000)}>>`);
  expect(await reasonOf({ do: "count" }, [deep])).toMatchObject({ reason: "damaged" });
  // a table of 66 MB in 64 KB
  const packed = deflateSync(Buffer.alloc(66 * 1024 * 1024, " "));
  const bomb = raw(
    cat,
    Buffer.concat([
      Buffer.from(
        `<</Type/ObjStm/N 1/First 10/Filter/FlateDecode/Length ${packed.length}>>\nstream\n`,
      ),
      packed,
      Buffer.from("\nendstream"),
    ]),
  );
  expect(await reasonOf({ do: "count" }, [bomb])).toMatchObject({ reason: "too-large" });
}, 30_000);
