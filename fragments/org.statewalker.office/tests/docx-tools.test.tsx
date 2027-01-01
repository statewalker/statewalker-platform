// @vitest-environment jsdom
// The tools of a document open in DOCX Editor, on its own engine: each does to the saved file what
// its name says.

import type { Editor } from "@docx-editor.dev/core/contracts/editor";
import { DocxEditor } from "@docx-editor.dev/react";
import type { EditorTool } from "@statewalker/core.sdk/client";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { markFound } from "../client/docx-found.js";
import { PageSetupDialog } from "../client/docx-panels.js";
import { useDocxTools } from "../client/docx-tools.js";
import type { Editing } from "../client/saving.js";
import { LABELS, type LabelKey } from "../src/labels.js";
import { makeWord } from "../src/word/edit.js";

// jsdom lays nothing out
beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(cleanup);

const t = (key: LabelKey) => LABELS[key];

/** DOCX Editor with a document made of `markdown`. */
async function open(
  markdown: string,
  editing: Partial<Editing> = {},
  change = (xml: string) => xml,
) {
  const made = unzipSync((await makeWord("a.docx", markdown, async () => undefined)).bytes);
  const main = "word/document.xml";
  made[main] = strToU8(change(strFromU8(made[main] as Uint8Array)));
  const bytes = zipSync(made);
  const now: { editor?: Editor; tools: readonly EditorTool[] } = { tools: [] };
  const save = vi.fn(async () => {});
  const given = { editable: true, unsaved: true, saving: false, save, ...editing } as Editing;
  const ask = { link: vi.fn(), picture: vi.fn(), pageSetup: vi.fn(), find: vi.fn() };
  function Tools({ editor }: { editor: Editor | null }) {
    now.tools = useDocxTools(editor, given, t, ask);
    return null;
  }
  const draw = (editor: Editor | null) => (
    <DocxEditor.Root
      document={bytes}
      onReady={(ready) => {
        now.editor = ready as unknown as Editor;
      }}
    >
      <DocxEditor.Viewport>
        <DocxEditor.Content />
      </DocxEditor.Viewport>
      <Tools editor={editor} />
    </DocxEditor.Root>
  );
  const view = render(draw(null));
  await waitFor(() => expect(now.editor).toBeDefined(), { timeout: 5000 });
  const editor = now.editor as Editor;
  await act(async () => view.rerender(draw(editor)));
  return {
    editor,
    ask,
    save,
    tool(id: string) {
      const tool = now.tools.find((one) => one.id === id);
      if (!tool) throw new Error(`no tool ${id}`);
      return tool;
    },
    ids: () => now.tools.map(({ id }) => id),
    async run(id: string) {
      await act(async () => this.tool(id).run?.());
    },
    async choose(id: string, choice: string) {
      const { value } = this.tool(id);
      if (value?.type !== "choice") throw new Error(`${id} is no choice`);
      await act(async () => value.set(choice));
    },
    /** Selects from the letter `from` to `to` of the paragraph `n`. */
    async select(n: number, from: number, to: number) {
      const blockId = `/word/document.xml#0.0.${n}`;
      await act(async () => {
        const range = { anchor: { blockId, offset: from }, head: { blockId, offset: to } };
        editor.exec({ type: "setSelection", range });
      });
    },
    /** A part as it would be saved. */
    async part(name = "word/document.xml") {
      const parts = unzipSync(new Uint8Array(await editor.save()));
      return strFromU8(parts[name] as Uint8Array);
    },
  };
}

const OFFER = "# Offer\n\nThe tiles come in May.\n";

test("the tools format the selected words, and say what they have", async () => {
  const d = await open(OFFER);
  await d.select(1, 4, 9);
  expect(d.tool("bold").pressed).toBe(false);
  await d.run("bold");
  expect(d.tool("bold").pressed).toBe(true);
  // in points, which the engine counts in halves
  await d.choose("size", "20");
  await d.choose("color", "c00000");
  await d.choose("highlight", "yellow");
  expect(d.tool("size").value).toMatchObject({ is: "20" });
  expect(d.tool("color").value).toMatchObject({ is: "c00000" });
  expect(d.tool("highlight").value).toMatchObject({ is: "yellow" });
  const xml = await d.part();
  const [run] = xml.match(/<w:r>(?:(?!<w:r>).)*<w:t>tiles<\/w:t><\/w:r>/) ?? [""];
  for (const look of ["<w:b/>", '<w:sz w:val="40"/>', 'w:val="C00000"', 'w:val="yellow"'])
    expect(run.toLowerCase()).toContain(look.toLowerCase());
  await d.choose("color", "auto");
  expect(d.tool("color").value).toMatchObject({ is: "auto" });
  expect(await d.part()).not.toContain("C00000");
  await d.run("undo");
  expect(d.tool("color").value).toMatchObject({ is: "c00000" });
  await d.run("undo");
  expect(d.tool("highlight").value).toMatchObject({ is: "none" });
  expect(d.tool("redo").enabled).toBe(true);
});

test("the paragraph takes a style, a list, a side and a spacing", async () => {
  const d = await open(OFFER);
  await d.select(1, 0, 0);
  // Word's own names begin with a small letter in the file
  expect(d.tool("style").value).toMatchObject({
    is: "Normal",
    choices: expect.arrayContaining([{ id: "Heading1", label: "Heading 1" }]),
  });
  await d.choose("style", "Heading1");
  await d.run("center");
  await d.choose("spacing", "1.5");
  expect(d.tool("center").pressed).toBe(true);
  expect(d.tool("left").pressed).toBe(false);
  let xml = await d.part();
  expect(xml.match(/<w:pStyle w:val="Heading1"\/>/g)).toHaveLength(2);
  expect(xml).toMatch(/<w:jc w:val="center"\/>/);
  expect(xml).toMatch(/<w:spacing [^>]*w:line="360"/);
  await d.run("bullets");
  expect(d.tool("bullets").pressed).toBe(true);
  xml = await d.part();
  expect(xml).toMatch(/<w:numPr>/);
});

test("what is inserted stands after the selected words and replaces none", async () => {
  for (const [id, made] of [
    ["footnote", "<w:footnoteReference "],
    ["table", "<w:tbl>"],
    ["pageBreak", '<w:br w:type="page"/>'],
  ] as const) {
    const d = await open(OFFER);
    await d.select(1, 4, 9);
    await d.run(id);
    const xml = await d.part();
    expect(xml, id).toContain(made);
    expect(xml.replace(/<[^>]*>/g, ""), id).toContain("The tiles come in May.");
    cleanup();
  }
});

test("the other tools ask the view, and Save saves", async () => {
  const d = await open(OFFER);
  for (const id of ["link", "picture", "pageSetup", "find"] as const) {
    await d.run(id);
    expect(d.ask[id]).toHaveBeenCalledOnce();
  }
  await d.run("save");
  expect(d.save).toHaveBeenCalledOnce();
});

test("the tools the Document Viewer has too keep their ids, and every tool has its text", async () => {
  const d = await open(OFFER);
  expect(d.ids()).toEqual(
    expect.arrayContaining(
      "save undo redo style bold italic underline strike bullets numbers left center right justify link picture table".split(
        " ",
      ),
    ),
  );
  expect(new Set(d.ids()).size).toBe(d.ids().length);
  for (const id of d.ids()) expect(d.tool(id).label, id).toBeTruthy();
});

test("beside the paragraph stand the tools that an icon or a value explains", async () => {
  const d = await open(OFFER);
  const beside = d.ids().filter((id) => d.tool(id).atSelection);
  expect(beside).toEqual(
    "style font size bold italic underline strike bullets numbers left center right justify link".split(
      " ",
    ),
  );
});

/** A landscape A4 section with narrow margins, before the upright one. */
const lying = (xml: string) =>
  xml.replace(
    "</w:p>",
    `</w:p><w:p><w:pPr><w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="700" w:right="700" w:bottom="700" w:left="700" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:pPr></w:p>`,
  );
/** Of each section its width, height and the margins on top and at the left. */
const pages = (xml: string) =>
  [...xml.matchAll(/<w:sectPr.*?<\/w:sectPr>/gs)].map(([section]) =>
    ["pgSz w", "pgSz h", "pgMar top", "pgMar left"].map((what) => {
      const [element, name] = what.split(" ");
      return Number(section.match(new RegExp(`<w:${element}[^>]* w:${name}="(\\d+)"`))?.[1]);
    }),
  );

test.each<[string, Record<string, string>, number[][]]>([
  // biome-ignore format: a table
  ["nothing", {}, [[16838, 11906, 700, 700], [11906, 16838, 1440, 1440]]],
  // biome-ignore format: a table
  ["one margin", { Top: "1" }, [[16838, 11906, 567, 700], [11906, 16838, 567, 1440]]],
  // biome-ignore format: a table
  ["upright", { Orientation: "portrait" }, [[11906, 16838, 700, 700], [11906, 16838, 1440, 1440]]],
  // biome-ignore format: a table
  ["another paper", { Paper: "A5" }, [[11906, 8391, 700, 700], [11906, 16838, 1440, 1440]]],
])(
  "the page setup changes what was changed, in sections that differ: %s",
  async (_, typed, now) => {
    const d = await open(OFFER, {}, lying);
    vi.spyOn(d.editor, "getPageGeometry").mockReturnValue([
      { box: { width: 842, height: 595 } },
      { box: { width: 595, height: 842 } },
    ] as never);
    const closed = vi.fn();
    render(<PageSetupDialog t={t} editor={d.editor} onClose={closed} />);
    for (const [label, value] of Object.entries(typed))
      fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`)), { target: { value } });
    await act(async () => fireEvent.click(screen.getByText(t("edit.apply"))));
    expect(closed).toHaveBeenCalledOnce();
    expect(pages(await d.part())).toEqual(now);
  },
);

test("whoever may only read has no tools", async () => {
  const d = await open(OFFER, { editable: false });
  expect(d.ids()).toEqual([]);
});

test("marks what a search found in a section, and leaves the document as it is", async () => {
  const d = await open(`${OFFER}\n# Later\n\nOther tiles.\n\nThe tiles of the roof.\n`);
  const before = await d.part();
  const set = vi.spyOn(d.editor, "setHighlights");
  const shown = vi.spyOn(d.editor, "scrollToBlock");
  const [, , later] = d.editor.getParagraphs();
  const found = { pattern: "tiles", flags: "i", near: "tiles of the roof" };
  const clear = markFound(d.editor, found, later?.blockId, undefined);
  const [name, ranges, options] = set.mock.lastCall ?? [];
  expect(ranges).toEqual([
    { blockId: "/word/document.xml#0.0.3", start: 6, length: 5 },
    { blockId: "/word/document.xml#0.0.4", start: 4, length: 5 },
  ]);
  expect(options?.activeIndex).toBe(1);
  expect(set.mock.results.at(-1)?.value).toMatchObject({ applied: 2 });
  expect(shown.mock.lastCall?.[0]).toBe("/word/document.xml#0.0.4");
  clear();
  expect(set.mock.lastCall).toEqual([name, []]);
  // its first section ends where the next one starts
  markFound(d.editor, found, undefined, later?.blockId);
  expect(set.mock.lastCall?.[1]).toEqual([
    { blockId: "/word/document.xml#0.0.1", start: 4, length: 5 },
  ]);
  set.mockClear();
  markFound(d.editor, { pattern: "slates" }, undefined, undefined);
  expect(set).not.toHaveBeenCalled();
  expect(await d.part()).toBe(before);
  expect(d.editor.can({ type: "undo" }).ok ?? false).toBe(false);
});
