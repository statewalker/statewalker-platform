// @vitest-environment jsdom
// What the hand does while the text changes under it: another's change, a tool, a key. An edit is
// written where the shape is by then, or not at all: the file stays a drawing. The browser's
// measures are stood in for: a unit of the drawing is a pixel.

import type {
  ClientElement,
  ComponentRender,
  DocumentProperties,
  EditorTool,
  InstanceContext,
  OutlineEntry,
} from "@statewalker/core.sdk/client";
import { expect, test, vi } from "vitest";
import { activate } from "../client/client.js";
import { readParts } from "../client/source.js";
import type { DrawingEditorProps } from "../src/api.js";

const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300">
  <rect id="air" width="400" height="260" fill="#dbeafe"/>
  <circle id="sun" cx="330" cy="60" r="30"/>
  <text id="name" x="100" y="200">My house</text>
</svg>
`;
const LONGER = DRAWING.replace("  <rect", "  <!-- a word from somebody else -->\n  <rect");

function open(text = DRAWING) {
  let render: ComponentRender<DrawingEditorProps> | undefined;
  activate({ define: (_: string, made: never) => (render = made) } as never);
  const told: {
    tools?: EditorTool[];
    outline?: { entries: OutlineEntry[]; go(id: string): void };
    properties?: DocumentProperties;
  } = {};
  const write = vi.fn();
  const context = {
    reading: false,
    write,
    action: vi.fn(async () => undefined),
    tools: (v: never) => (told.tools = v),
    outline: (v: never) => (told.outline = v),
    properties: (v: never) => (told.properties = v),
    selection: vi.fn(),
    state: { get: () => undefined, changed: vi.fn(), keep: () => () => undefined },
  } as unknown as InstanceContext;
  const uri = "resource://notes/a.svg";
  const made = render?.({ text, uri }, context) as ClientElement;
  document.body.replaceChildren(made.element);
  const frame = made.element.querySelector("iframe") as HTMLIFrameElement;
  const drawn = frame.contentDocument as Document;
  drawn.write(frame.srcdoc);
  Object.assign((frame.contentWindow as unknown as { Element: typeof Element }).Element.prototype, {
    getScreenCTM: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    getBBox: () => ({ x: 300, y: 30, width: 60, height: 60 }),
    getClientRects: () => [{}],
  });
  // the pointer is always on the sun
  drawn.elementsFromPoint = () => [...drawn.querySelectorAll("#sun")];
  frame.dispatchEvent(new Event("load"));
  const over = made.element.querySelector("[role=application]") as SVGElement;
  const point = (type: string, clientX: number, clientY: number) =>
    over.dispatchEvent(
      new PointerEvent(type, { clientX, clientY, button: 0, bubbles: true, cancelable: true }),
    );
  const key = (key: string, at: Element = over) =>
    at.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  const tool = (id: string) =>
    [...(told.tools ?? []), ...(told.properties?.fields ?? [])].find((t) => t.id === id);
  const field = () => made.element.querySelector("input") as HTMLInputElement;
  return {
    drawn,
    field,
    key,
    point,
    tool,
    go: (id: string) => told.outline?.go(id),
    set: (id: string, to: string) => {
      const value = tool(id)?.value;
      if (value?.type === "color" || value?.type === "text") value.set?.(to);
    },
    retype: (words: string) => {
      told.outline?.go("#name");
      key("Enter");
      field().value = words;
    },
    others: async (next: string) => {
      made.update?.({ text: next, uri });
      await vi.waitFor(() => expect(told.outline?.entries.length).toBe(3));
    },
    /** The file as it was written last, or as it was. */
    written: () => {
      made.dispose?.();
      const last = (write.mock.calls.at(-1)?.[1] as string | undefined) ?? text;
      expect(readParts(last)).toBeDefined();
      return last;
    },
  };
}

test("a shape dragged and let go is moved", () => {
  const { point, written } = open();
  point("pointerdown", 330, 60);
  point("pointermove", 300, 70);
  point("pointerup", 300, 70);
  expect(written()).toBe(DRAWING.replace('cx="330" cy="60"', 'cx="300" cy="70"'));
});

test("another's change ends a drag: the file is theirs, as they wrote it", async () => {
  const { point, others, written } = open();
  point("pointerdown", 330, 60);
  point("pointermove", 300, 70);
  await others(LONGER);
  point("pointermove", 200, 70);
  point("pointerup", 200, 70);
  const last = written();
  expect([DRAWING, LONGER]).toContain(last);
});

test("a key that changes the shape ends a drag of it", () => {
  const { point, key, written } = open();
  point("pointerdown", 330, 60);
  point("pointermove", 200, 70);
  key("Backspace");
  point("pointerup", 200, 70);
  expect(written()).toBe(DRAWING.replace(/\n {2}<circle.*/, ""));
});

test("Escape ends a drag: what is seen is the file, wherever the pointer goes on", () => {
  const { drawn, point, key, written } = open();
  point("pointerdown", 330, 60);
  point("pointermove", 200, 60);
  expect(drawn.querySelector("#sun")?.getAttribute("transform")).toContain("translate");
  key("Escape");
  point("pointermove", 100, 60);
  expect(drawn.querySelector("#sun")?.hasAttribute("transform")).toBe(false);
  point("pointerup", 100, 60);
  expect(written()).toBe(DRAWING);
});

test("words typed while another changes the file go into their text", async () => {
  const { retype, others, key, field, written } = open();
  retype("The cabin");
  await others(LONGER);
  key("Enter", field());
  expect(written()).toBe(LONGER.replace("My house", "The cabin"));
});

test("words are not typed into another text that took the place of theirs", async () => {
  const nameless = DRAWING.replace(' id="name"', "");
  const { go, key, field, others, written } = open(nameless);
  go("//2");
  key("Enter");
  field().value = "The cabin";
  const theirs = nameless.replace("My house", "No entry");
  await others(theirs);
  key("Enter", field());
  expect([nameless, theirs]).toContain(written());
});

test("a tool used while typing takes the words first, and acts on the text where it is then", () => {
  const { retype, field, tool, written } = open();
  retype("A much longer name of the house");
  tool("remove")?.run?.();
  expect(field()).toBeNull();
  tool("undo")?.run?.();
  tool("duplicate")?.run?.();
  expect(written().match(/A much longer name of the house/g)).toHaveLength(2);
});

test("Undo while typing takes back the words alone", () => {
  const { retype, set, go, tool, written } = open();
  go("#sun");
  set("fill", "#ff0000");
  retype("The cabin");
  tool("undo")?.run?.();
  expect(written()).toBe(DRAWING.replace('r="30"', 'r="30" fill="#ff0000"'));
});

test.each(["rectangle", "ellipse", "line"])(
  "a typed color is written whole into a new %s",
  (kind) => {
    const { point, key, set, tool, written } = open();
    key("Escape");
    set("fill", 'url("#sea")');
    set("stroke", 'url("#sea")');
    tool(kind)?.run?.();
    point("pointerdown", 10, 10);
    point("pointermove", 90, 90);
    point("pointerup", 90, 90);
    const made = readParts(written())?.at(-1);
    expect(made?.attributes.find((a) => a.name === "stroke")?.value).toBe('url("#sea")');
  },
);

test("a typed color is written whole into new words", () => {
  const { point, set, tool, key, field, written } = open();
  set("fill", 'url("#sea")');
  tool("text")?.run?.();
  point("pointerdown", 10, 10);
  field().value = "Sea & sky";
  key("Enter", field());
  expect(written()).toContain('fill="url(&quot;#sea&quot;)">Sea &amp; sky</text>');
});

test("a change after which the file would be no drawing is not made", () => {
  const { retype, field, key, tool, written } = open();
  retype("bell \u0007");
  key("Enter", field());
  expect(tool("undo")).toMatchObject({ enabled: false });
  expect(written()).toBe(DRAWING);
});
