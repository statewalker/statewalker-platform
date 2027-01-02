// @vitest-environment jsdom
// The tools of a presentation open in PPTX Editor, on its own engine: each does to the saved file
// what its name says.

import type { EditorSelection, PptxEditorInstance } from "@pptx-editor.dev/core/editor";
import { PptxEditor } from "@pptx-editor.dev/react";
import type { EditorTool } from "@statewalker/core.sdk/client";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { drawnSlide } from "../client/pptx.js";
import { titlesOf, usePptxTools } from "../client/pptx-tools.js";
import type { Editing } from "../client/saving.js";
import { LABELS, type LabelKey } from "../src/labels.js";
import { makePowerPoint } from "../src/make/powerpoint.js";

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
const DECK = "# Harbour\n\n## Costs\n\n- Tiles\n- Glue\n\n## Dates\n\nIn May.\n";

/** PPTX Editor with a presentation made of `markdown`. */
async function open(markdown = DECK, editing: Partial<Editing> = {}) {
  const { bytes } = await makePowerPoint(markdown, async () => undefined);
  const now: { editor?: PptxEditorInstance; tools: readonly EditorTool[] } = { tools: [] };
  const save = vi.fn(async () => {});
  const given = { editable: true, unsaved: true, saving: false, save, ...editing } as Editing;
  const ask = { link: vi.fn(), picture: vi.fn(), find: vi.fn() };
  function Tools({ editor }: { editor: PptxEditorInstance | null }) {
    now.tools = usePptxTools(editor, given, t, ask);
    return null;
  }
  const draw = (editor: PptxEditorInstance | null) => (
    <PptxEditor.Root
      document={bytes}
      onReady={(ready) => {
        now.editor = ready;
      }}
    >
      <PptxEditor.Viewport>
        <PptxEditor.Content />
      </PptxEditor.Viewport>
      <Tools editor={editor} />
    </PptxEditor.Root>
  );
  const view = render(draw(null));
  await waitFor(() => expect(now.editor?.snapshot().slides.length).toBeGreaterThan(0));
  const editor = now.editor as PptxEditorInstance;
  await act(async () => view.rerender(draw(editor)));
  const parts = () => unzipSync(editor.save() as Uint8Array);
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
    async go(slide: number) {
      await act(async () => editor.goToSlide(slide));
    },
    async select(selection: EditorSelection) {
      await act(async () => editor.setSelection(selection));
    },
    /** What is on the slide, from the back to the front. */
    things: () =>
      [...view.container.querySelectorAll('.pptx-surface__slide [data-layer="slide"]')].map(
        (thing) => thing.getAttribute("data-node-id") as string,
      ),
    /** The slides as they would be saved, in their order. */
    slides() {
      const saved = parts();
      const text = (name: string) => strFromU8(saved[name] as Uint8Array);
      const rels = text("ppt/_rels/presentation.xml.rels");
      return [...text("ppt/presentation.xml").matchAll(/<p:sldId [^>]*r:id="([^"]+)"/g)].map(
        ([, id]) => {
          const [rel = ""] = rels.match(new RegExp(`<Relationship [^>]*Id="${id}"[^>]*>`)) ?? [];
          return text(`ppt/${rel.match(/Target="(?:\/ppt\/)?([^"]+)"/)?.[1]}`);
        },
      );
    },
    texts(): string[] {
      return this.slides().map((xml) =>
        [...xml.matchAll(/<a:t>([^<]*)/g)].map(([, words]) => words).join("|"),
      );
    },
  };
}

test("slides are added, moved, hidden and deleted", async () => {
  const d = await open();
  expect(d.texts()).toEqual(["Harbour", "Costs|Tiles|Glue", "Dates|In May."]);
  await d.go(1);
  expect(d.tool("slideUp").enabled).toBe(true);
  await d.run("slideDown");
  expect(d.texts()).toEqual(["Harbour", "Dates|In May.", "Costs|Tiles|Glue"]);
  expect(d.tool("slideDown").enabled).toBe(false);
  await d.run("slideUp");
  await d.go(1);
  await d.run("duplicateSlide");
  expect(d.texts()).toEqual(["Harbour", "Costs|Tiles|Glue", "Costs|Tiles|Glue", "Dates|In May."]);
  await d.go(2);
  await d.run("deleteSlide");
  expect(d.texts()).toHaveLength(3);
  await d.run("undo");
  expect(d.texts()).toHaveLength(4);
  await d.run("newSlide");
  expect(d.texts()).toHaveLength(5);
  await d.go(0);
  await d.run("hideSlide");
  expect(d.tool("hideSlide").pressed).toBe(true);
  expect(d.slides()[0]).toMatch(/<p:sld [^>]*show="0"/);
});

test("the outline names each slide by its title, as it is now", async () => {
  const d = await open();
  expect(titlesOf(d.editor)).toEqual(["Harbour", "Costs", "Dates"]);
  await d.run("newSlide");
  await d.go(0);
  await act(async () => {
    d.editor.exec({ type: "replaceAll", query: "Harbour", replacement: "Port" });
  });
  expect(titlesOf(d.editor)).toEqual(["Port", "", "Costs", "Dates"]);
});

test("the slide takes another layout", async () => {
  const d = await open();
  const { value } = d.tool("layout");
  if (value?.type !== "choice") throw new Error("no choice");
  const other = value.choices.find(({ id }) => id !== value.is);
  expect(other?.label).toBeTruthy();
  await d.choose("layout", other?.id ?? "");
  expect(d.tool("layout").value).toMatchObject({ is: other?.id });
});

test("shapes, lines, text boxes and tables are put on the slide, and coloured", async () => {
  const d = await open();
  const before = d.things().length;
  await d.choose("shape", "ellipse");
  expect(d.slides()[0]).toContain('prst="ellipse"');
  await d.choose("fill", "c00000");
  expect(d.tool("fill").value).toMatchObject({ is: "c00000" });
  await d.choose("lineColor", "0070c0");
  await d.choose("lineWidth", "3");
  expect(d.tool("lineWidth").value).toMatchObject({ is: "3" });
  const [shape = ""] =
    d.slides()[0]?.match(/<p:sp>(?:(?!<p:sp>).)*prst="ellipse".*?<\/p:sp>/) ?? [];
  expect(shape.toLowerCase()).toMatch(/<a:solidfill><a:srgbclr val="c00000"/);
  expect(shape.toLowerCase()).toMatch(/<a:ln [^>]*w="38100".*0070c0/);
  await d.choose("fill", "none");
  expect(d.tool("fill").value).toMatchObject({ is: "none" });
  await d.choose("line", "arrow");
  expect(d.slides()[0]).toContain("<p:cxnSp>");
  await d.run("textBox");
  expect(d.slides()[0]).toContain('txBox="1"');
  await d.run("table");
  expect(d.slides()[0]).toContain("<a:tbl>");
  expect(d.things().length).toBeGreaterThanOrEqual(before + 4);
});

test("things are ordered, lined up, grouped, doubled and deleted", async () => {
  const d = await open();
  await d.choose("shape", "ellipse");
  await d.choose("shape", "star5");
  const order = () =>
    [...(d.slides()[0] ?? "").matchAll(/prst="(ellipse|star5)"/g)].map((m) => m[1]);
  expect(order()).toEqual(["ellipse", "star5"]);
  await d.choose("order", "back");
  expect(order()).toEqual(["star5", "ellipse"]);
  await d.choose("place", "left");
  expect(d.editor.snapshot().geometry?.x).toBe(0);
  const count = d.things().length;
  await d.run("duplicate");
  expect(order()).toHaveLength(3);
  await d.run("delete");
  expect(d.things()).toHaveLength(count);
  // behind the title stands the star
  const two = [0, 2].map((n) => d.things()[n] as string);
  await d.select({ kind: "shapes", nodeIds: two });
  expect(d.tool("groupObjects").enabled).toBe(true);
  await d.run("groupObjects");
  expect(d.slides()[0]).toContain("<p:grpSp>");
  await d.run("ungroup");
  expect(d.slides()[0]).not.toContain("<p:grpSp>");
});

test("a slide takes a transition, and a shape an animation", async () => {
  const d = await open();
  expect(d.tool("transition").value).toMatchObject({ is: "none" });
  await d.choose("transition", "push");
  expect(d.tool("transition").value).toMatchObject({ is: "push" });
  expect(d.slides()[0]).toMatch(/<p:transition[^>]*>(?:(?!<\/p:transition>).)*<p:push/);
  expect(d.slides()[1]).not.toContain("<p:transition");
  expect(d.tool("animation").enabled).toBe(false);
  await d.choose("shape", "ellipse");
  expect(d.tool("animation")).toMatchObject({ enabled: true, value: { is: "none" } });
  expect(d.tool("animationStart").enabled).toBe(false);
  await d.choose("animation", "flyIn");
  await d.choose("animationStart", "afterPrevious");
  expect(d.slides()[0]).toContain('nodeType="afterEffect"');
  // another one in its place, which starts as the first did
  await d.choose("animation", "zoom");
  expect(d.tool("animation").value).toMatchObject({ is: "zoom" });
  expect(d.tool("animationStart").value).toMatchObject({ is: "afterPrevious" });
  expect(d.slides()[0]?.match(/presetClass=/g)).toHaveLength(1);
  await d.run("undo");
  expect(d.tool("animation").value).toMatchObject({ is: "flyIn" });
  await d.choose("animation", "none");
  expect(d.slides()[0]).not.toContain("presetClass=");
});

test("the tools format the selected words, and say what they have", async () => {
  const d = await open();
  await d.go(1);
  const [, body = ""] = d.things();
  const point = (offset: number) => ({ paragraph: 0, offset });
  await d.select({ kind: "text", nodeId: body, anchor: point(0), focus: point(5) });
  await d.run("bold");
  expect(d.tool("bold").pressed).toBe(true);
  await d.choose("size", "20");
  await d.choose("color", "c00000");
  await d.run("center");
  await d.choose("spacing", "1.5");
  await d.run("numbers");
  expect(d.tool("size").value).toMatchObject({ is: "20" });
  expect(d.tool("color").value).toMatchObject({ is: "c00000" });
  expect(d.tool("center").pressed).toBe(true);
  expect(d.tool("numbers").pressed).toBe(true);
  const xml = d.slides()[1]?.toLowerCase() ?? "";
  for (const look of ['b="1"', 'sz="2000"', "c00000", 'algn="ctr"', "150000", "<a:buautonum"])
    expect(xml).toContain(look);
  await d.run("undo");
  expect(d.tool("numbers").pressed).toBe(false);
});

test("beside what is selected stand the tools of a shape, or those of a text", async () => {
  const d = await open();
  const beside = () => d.ids().filter((id) => d.tool(id).atSelection);
  const [title = ""] = d.things();
  await d.select({ kind: "shapes", nodeIds: [title] });
  expect(beside()).toEqual(["link", "fill", "duplicate", "delete"]);
  const point = { paragraph: 0, offset: 0 };
  await d.select({ kind: "text", nodeId: title, anchor: point, focus: point });
  expect(beside()).toEqual(
    "link font size bold italic underline strike bullets numbers left center right justify".split(
      " ",
    ),
  );
});

test("the other tools ask the view, and Save saves", async () => {
  const d = await open();
  const [title = ""] = d.things();
  await d.select({ kind: "shapes", nodeIds: [title] });
  for (const id of ["link", "picture", "find"] as const) {
    await d.run(id);
    expect(d.ask[id]).toHaveBeenCalledOnce();
  }
  await d.run("save");
  expect(d.save).toHaveBeenCalledOnce();
  expect(new Set(d.ids()).size).toBe(d.ids().length);
  for (const id of d.ids()) expect(d.tool(id).label, id).toBeTruthy();
});

test("whoever may only read can still present", async () => {
  const d = await open(DECK, { editable: false });
  expect(d.ids()).toEqual(["present"]);
});

test("what was found is looked for on the slide gone to, and on no other", async () => {
  const { editor } = await open();
  await act(async () => editor.goToSlide(1));
  const drawn = (to: number) => drawnSlide(document.body, editor, to).toString();
  await waitFor(() => expect(drawn(2)).toContain("Tiles"));
  expect(drawn(3)).toBe("");
});
