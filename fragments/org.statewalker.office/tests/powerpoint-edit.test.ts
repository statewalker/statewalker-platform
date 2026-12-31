// The words of slides and notes replaced in the file's own parts, in the look they have.

import type { DocumentEdit } from "@statewalker/system.files/api";
import { notEdited } from "@statewalker/system.files/content";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { expect, test } from "vitest";
import { officeDocument } from "../src/content/index.js";
import { makePowerPoint } from "../src/make/powerpoint.js";
import { editPowerPoint } from "../src/powerpoint/edit.js";

const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const rel = (id: string, kind: string, target: string) =>
  `<Relationship Id="${id}" Type="${REL}/${kind}" Target="${target}"/>`;
const r = (text: string, look = "") => `<a:r>${look}<a:t>${text}</a:t></a:r>`;
const p = (inner: string) => `<a:p>${inner}</a:p>`;
const sp = (inner: string, kind = "") =>
  `<p:sp><p:nvSpPr><p:nvPr>${kind && `<p:ph type="${kind}"/>`}</p:nvPr></p:nvSpPr><p:txBody>${inner}</p:txBody></p:sp>`;
const slide = (inner: string) => `<p:sld><p:cSld><p:spTree>${inner}</p:spTree></p:cSld></p:sld>`;
const BOLD = '<a:rPr lang="en" b="1"/>';

const deck = (one: string, two = sp(p(r("Costs")), "title")) =>
  zipSync(
    Object.fromEntries(
      Object.entries({
        "ppt/presentation.xml":
          '<p:presentation><p:sldIdLst><p:sldId id="1" r:id="rId1"/><p:sldId id="2" r:id="rId2"/></p:sldIdLst></p:presentation>',
        "ppt/_rels/presentation.xml.rels": `<R>${rel("rId1", "slide", "slides/slide7.xml")}${rel("rId2", "slide", "slides/slide2.xml")}</R>`,
        "ppt/slides/slide7.xml": slide(one),
        "ppt/slides/slide2.xml": slide(two),
        "ppt/slides/_rels/slide7.xml.rels": `<R>${rel("rId1", "notesSlide", "../notesSlides/notesSlide1.xml")}</R>`,
        "ppt/notesSlides/notesSlide1.xml": slide(
          sp(p(r("Say it slowly")), "body") + sp(p(r("Say it slowly")), "ftr"),
        ),
        "ppt/media/x.bin": "kept",
      }).map(([name, text]) => [name, strToU8(text)]),
    ),
  );
const run = (bytes: Uint8Array, ...edits: DocumentEdit[]) => {
  const made = editPowerPoint("a.pptx", bytes, edits);
  const parts = unzipSync(made.bytes);
  return { ...made, part: (name: string) => strFromU8(parts[`ppt/${name}`] as Uint8Array) };
};
const replace = (old: string, next: string, more = {}): DocumentEdit => ({
  ...{ do: "replace", old, new: next },
  ...more,
});
const refused = (bytes: Uint8Array, edit: DocumentEdit) => {
  try {
    run(bytes, edit);
  } catch (e) {
    const no = notEdited(e);
    return no ? `${no.code} ${no.data.what ?? ""}` : e;
  }
  return "not refused";
};

const FIRST =
  sp(p(r("Plan")), "title") +
  sp(p(r("The roof ") + r("costs 300", BOLD) + r(" euros &amp; more"))) +
  sp(p(r("7")), "sldNum");

test("words are replaced over their runs, and keep their look", () => {
  const { part, places } = run(
    deck(FIRST),
    replace("roof costs 300 euros", "new roof costs 450 euros", { section: "plan" }),
  );
  expect(part("slides/slide7.xml")).toBe(
    slide(
      sp(p(r("Plan")), "title") +
        sp(p(r("The new roof ") + r("costs 450", BOLD) + r(" euros &amp; more"))) +
        sp(p(r("7")), "sldNum"),
    ),
  );
  expect(part("media/x.bin")).toBe("kept");
  expect(places).toEqual([
    {
      ...{ edit: 1, where: "Slide 1: Plan" },
      before: "The roof costs 300 euros & more",
      after: "The new roof costs 450 euros & more",
    },
  ]);
});

test("a title and the notes are changed, and a slide keeps its key", () => {
  const { bytes, part, places } = run(
    deck(FIRST),
    replace("Plan", "The plan", { section: "plan" }),
    replace("> Say it **slowly**", "Say it fast", { section: "plan" }),
  );
  expect(places.map((p) => p.where)).toEqual(["Slide 1: Plan", "Slide 1: Plan, notes"]);
  expect(part("notesSlides/notesSlide1.xml")).toContain(p(r("Say it fast")));
  // the notes' footer is no text of theirs
  expect(part("notesSlides/notesSlide1.xml")).toContain(p(r("Say it slowly")));
  expect(officeDocument("a.pptx", bytes).markdown()).toContain("# The plan");
});

test("several lines stand as lines in the look of the words", () => {
  const { part } = run(deck(FIRST), replace("costs 300", "costs\n450"));
  expect(part("slides/slide7.xml")).toContain(
    `${r("costs", BOLD)}<a:br>${BOLD}</a:br>${r("450", BOLD)}`,
  );
});

test("what cannot be replaced is refused, with the reason", () => {
  const twice = sp(p(r("one one")));
  expect(refused(deck(twice), replace("one", "two"))).toContain("several-there");
  expect(
    run(deck(twice), replace("one", "two", { all: true })).part("slides/slide7.xml"),
  ).toContain("two two");
  expect(refused(deck(twice), replace("none", "two"))).toContain("not-there");
  expect(refused(deck(twice), replace("one", "x", { section: "none" }))).toContain("edit-section");
  expect(refused(deck(twice), { do: "add", markdown: "x" })).toContain("only words are replaced");
  const dated = sp(p(`${r("On ")}<a:fld type="datetime"><a:t>1 May</a:t></a:fld>`));
  expect(refused(deck(dated), replace("1 May", "2 May"))).toContain("a field");
  const shape = `<mc:AlternateContent><mc:Choice>${twice}</mc:Choice><mc:Fallback>${twice}</mc:Fallback></mc:AlternateContent>`;
  expect(refused(deck(shape), replace("one one", "two"))).toContain("second copy");
});

test("a presentation made here is changed here, in its tables too", async () => {
  const { bytes } = await makePowerPoint(
    "# Offer\n\n## Prices\n\n| Name | Euros |\n| --- | --- |\n| Tea | 3 |\n",
    async () => undefined,
  );
  const next = run(bytes, replace("Tea", "Green tea", { section: "prices" })).bytes;
  expect(officeDocument("a.pptx", next).markdown()).toMatch(/\| Green tea +\| 3/);
});
