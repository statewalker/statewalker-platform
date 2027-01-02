// What a link can lead to (client/links.ts): which files, headings and pictures are found for what
// is typed, how their addresses are written, and what a preview holds.

import type { InstanceContext } from "@statewalker/core.sdk/client";
import { best, slugsOf } from "@statewalker/system.files/addresses";
import { expect, test, vi } from "vitest";
import { readDocument } from "../client/document.js";
import { headingsIn, Links } from "../client/links.js";

const FILES: Record<string, string> = {
  "Home.md": "# Home\n",
  "Rooms/Lamp room.md":
    "---\ntitle: x\n---\n\n# Lamp room\n\nBright.\n\n## Costs (2026)\n\nMuch.\n\n### Wire\n\nLong.\n\n## Costs (2026)\n\nMore.\n",
  "Rooms/Hall.md": "# Hall\n\n## Doors\n",
  "Pictures/lamp.png": "",
  "Rooms/50% off?.md": "",
};
function linksOf({ fromTop = false, uri = "resource://home/Rooms/Hall.md" } = {}) {
  const written: Record<string, string> = {};
  const run = vi.fn(async (id: string, input: { uri: string; text: string }) => {
    if (id === "system.files/find-files")
      return {
        projects: [
          { uri: "resource://home/", paths: Object.keys(FILES) },
          { uri: "resource://homes/", paths: ["Secret.md"] },
        ],
      };
    const path = decodeURIComponent(input.uri.slice("resource://home/".length));
    if (id === "system.files/write") written[path] = input.text;
    return { exists: path in FILES || path in written };
  });
  const read = async (at: string) =>
    new TextEncoder().encode(FILES[decodeURIComponent(at.slice("resource://home/".length))]);
  const context = { run, content: { read } } as unknown as InstanceContext;
  const own = readDocument(FILES["Rooms/Hall.md"] ?? "").blocks;
  return { links: new Links(context, uri, fromTop, () => own), run, written };
}
const hrefs = (items: { href: string }[]) => items.map((item) => item.href);

test("a note and a file are found by their names, their addresses relative to the note", async () => {
  const { links } = linksOf();
  expect(hrefs(await links.targets("lamp"))).toEqual([
    "Lamp%20room.md",
    "../Pictures/lamp.png",
    "lamp.md",
  ]);
  const all = (await links.targets("")).map((x) => x.label);
  expect(all).toContain("Home");
  expect(all).not.toContain("Hall");
  expect(all).not.toContain("Secret");
});

test("from the top of the project when so set", async () => {
  const { links } = linksOf({ fromTop: true });
  expect(hrefs(await links.targets("lamp room"))).toEqual(["/Rooms/Lamp%20room.md"]);
});

test("a name no note has is offered as a new note beside this one", async () => {
  const { links } = linksOf();
  expect((await links.targets("Cellar")).at(-1)).toMatchObject({
    label: "Cellar",
    detail: "New note",
    href: "Cellar.md",
  });
  // a note has it, whatever its case; a name no file can have
  expect((await links.targets("home")).some((x) => x.detail === "New note")).toBe(false);
  expect(await links.targets("a/b?")).toEqual([]);
});

test("after a # the headings, those of the note itself without its name", async () => {
  const { links } = linksOf();
  expect(hrefs(await links.targets("#doo"))).toEqual(["#doors"]);
  expect(hrefs(await links.targets("lamp room#costs"))).toEqual([
    "Lamp%20room.md#costs-2026",
    "Lamp%20room.md#costs-2026-1",
  ]);
  expect(await links.targets("nothing#costs")).toEqual([]);
});

test("after ![ the pictures and the other notes, and the headings of one", async () => {
  const { links } = linksOf();
  expect(hrefs(await links.shown("lamp"))).toEqual(["../Pictures/lamp.png", "Lamp%20room.md"]);
  expect(hrefs(await links.shown("lamp#wire"))).toEqual(["Lamp%20room.md#wire"]);
  // with nothing typed yet, the pictures alone
  expect(hrefs(await links.shown("")).every((href) => href.endsWith(".png"))).toBe(true);
  expect(await links.shown("#doors")).toEqual([]);
});

test("where an address leads, and what the preview of a part holds", async () => {
  const { links } = linksOf();
  const place = await links.placeOf("Lamp%20room.md#costs-2026");
  expect(place).toEqual({
    path: "Rooms/Lamp room.md",
    uri: "resource://home/Rooms/Lamp room.md",
    part: "costs-2026",
  });
  const text = (blocks: object[]) => blocks.map((b) => JSON.stringify(b)).join("\n");
  const part = text(await links.preview(place?.uri ?? "", "costs-2026"));
  expect(part).toContain("Long.");
  expect(part).not.toContain("Bright.");
  expect(part).not.toContain("More.");
  expect(text(await links.preview(place?.uri ?? "", ""))).toContain("Bright.");
  expect((await links.placeOf("50%25%20off%3F.md"))?.uri).toBe(
    "resource://home/Rooms/50%25 off%3F.md",
  );
  expect(await links.placeOf("https://example.org")).toBeUndefined();
  expect(await links.placeOf("#part")).toBeUndefined();
  // the source of an answer kept as a note may be a document of another storage (#1167)
  expect(await links.placeOf("resource://docs/guide/The%20roof.docx#what-we-do")).toEqual({
    path: "The roof.docx",
    uri: "resource://docs/guide/The%20roof.docx",
    part: "what-we-do",
  });
});

test("a note someone made meanwhile is opened, not written over", async () => {
  const { links, written, run } = linksOf();
  const place = { path: "Home.md", uri: "resource://home/Home.md", part: "" };
  await links.create(place);
  expect(written).toEqual({});
  expect(run).toHaveBeenLastCalledWith("system.files/open", { uri: place.uri });
});

test("a link opens a file at the heading or the lines it names", async () => {
  const run = vi.fn(async () => ({ projects: [{ uri: "resource://home/", paths: [] }] }));
  const open = vi.fn(async () => undefined);
  const context = { run, open } as unknown as InstanceContext;
  const links = new Links(context, "resource://home/a.md", false, () => []);
  for (const href of ["a.ts#L4-L9", "a.ts#L4", "b.md#costs", "b.md"]) await links.follow(href);
  expect(open.mock.calls).toEqual([
    ["resource://home/a.ts", { newTab: false, place: { startLine: 4, endLine: 9 } }],
    ["resource://home/a.ts", { newTab: false, place: { startLine: 4 } }],
    ["resource://home/b.md", { newTab: false, place: { section: "costs" } }],
    ["resource://home/b.md", { newTab: false }],
  ]);
});

test("the ids of headings are GitHub's", () => {
  expect(slugsOf(["Costs, in €", "Été à Paris", "a_b-c", "Costs, in €"])).toEqual([
    "costs-in-",
    "été-à-paris",
    "a_b-c",
    "costs-in--1",
  ]);
});

test("the start of a name is worth more than its middle, all words must be there", () => {
  const items = ["Old lamp", "Lamp", "Clamp", "Lampshade"].map((label) => ({ label }));
  expect(best("lamp", items).map((x) => x.label)).toEqual([
    "Lamp",
    "Lampshade",
    "Old lamp",
    "Clamp",
  ]);
  expect(best("lamp old", items).map((x) => x.label)).toEqual(["Old lamp"]);
});

test("headings are found by their lines, none in code, one underlined too", () => {
  const text =
    "# One *two*\n\ntext\n\n```md\n# not one\n```\n\nThree\n=====\n\n- a\n\n---\n\n    # code\n\n### Four\n";
  const found = headingsIn(text);
  expect(found.map((h) => [h.level, h.label])).toEqual([
    [1, "One two"],
    [1, "Three"],
    [3, "Four"],
  ]);
  expect(found.map((h) => text.slice(h.at).split("\n")[0])).toEqual([
    "# One *two*",
    "Three",
    "### Four",
  ]);
});

test("a preview of a huge note reads a little of it, and one too large not at all", async () => {
  const paragraph = "word [a](b) *c* ".repeat(30_000);
  const context = (size: number, read = vi.fn()) => ({
    read,
    links: new Links(
      {
        run: async () => ({ exists: true, size, projects: [] }),
        content: { read },
      } as unknown as InstanceContext,
      "resource://home/a.md",
      false,
      () => [],
    ),
  });
  const big = context(
    paragraph.length,
    vi.fn(async () => new TextEncoder().encode(`${paragraph}\n\n# End\n\nLast.\n`)),
  );
  const said = JSON.stringify(await big.links.preview("resource://home/b.md", ""));
  expect(said.length).toBeLessThan(400_000);
  expect(JSON.stringify(await big.links.preview("resource://home/b.md", "end"))).toContain("Last.");
  expect(big.read).toHaveBeenCalledTimes(1); // kept for the next letters
  const huge = context(50_000_000);
  expect(await huge.links.preview("resource://home/b.md", "")).toEqual([]);
  expect(huge.read).not.toHaveBeenCalled();
});
