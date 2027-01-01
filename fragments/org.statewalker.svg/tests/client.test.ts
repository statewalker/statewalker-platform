// @vitest-environment jsdom
// The editor in a page: the tools, layers and values it gives the page to draw, and what they
// write into the file. Measures (a box, what is under the pointer) are the browser's: a shape is
// selected by its layer here.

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
import type { DrawingEditorProps } from "../src/api.js";

const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50">
  <!-- kept -->
  <rect id="wall" width="40" height="20" fill="#aabbcc"/>
  <circle id="sun" cx="80" cy="10" r="5"/>
</svg>
`;

interface Told {
  tools?: EditorTool[];
  outline?: { entries: OutlineEntry[]; layers?: boolean } & Record<string, unknown>;
  properties?: DocumentProperties;
}

async function open(text = DRAWING, given: { locked?: string } = {}) {
  let render: ComponentRender<DrawingEditorProps> | undefined;
  activate({ define: (_: string, made: never) => (render = made) } as never);
  const told: Told = {};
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
  const made = render?.(
    { text, uri: "resource://notes/a.svg", ...given },
    context,
  ) as ClientElement;
  document.body.replaceChildren(made.element);
  const frame = made.element.querySelector("iframe") as HTMLIFrameElement;
  // jsdom reads no `srcdoc`
  frame.contentDocument?.write(frame.srcdoc);
  frame.dispatchEvent(new Event("load"));
  expect(frame.contentDocument?.body.querySelector("svg")).not.toBeNull();
  const tool = (id: string) => told.tools?.find((t) => t.id === id) as EditorTool;
  const layer = (label: string) => {
    const all = (of: readonly OutlineEntry[]): OutlineEntry[] =>
      of.flatMap((e) => [e, ...all(e.children ?? [])]);
    return all(told.outline?.entries ?? []).find((e) => e.label === label) as OutlineEntry;
  };
  const outline = () =>
    told.outline as unknown as Record<
      "go" | "hide" | "lock" | "move",
      (...args: unknown[]) => void
    >;
  /** The drawing as it was written last, when it was. */
  const written = () => {
    made.dispose?.();
    return write.mock.calls.at(-1)?.[1] as string | undefined;
  };
  return { made, told, tool, layer, outline, written, frame, context };
}

test("its drawing tools are in the hand, one at a time; those of a shape wait for one", async () => {
  const { told, tool } = await open();
  const hand = () => told.tools?.filter((t) => t.inHand).map((t) => [t.id, t.pressed]);
  expect(hand()).toEqual([
    ["select", true],
    ["rectangle", false],
    ["ellipse", false],
    ["line", false],
    ["text", false],
  ]);
  tool("ellipse").run?.();
  expect(hand()?.filter(([, on]) => on)).toEqual([["ellipse", true]]);
  expect(tool("remove").enabled).toBe(false);
  expect(told.properties?.fields.length).toBeGreaterThan(0);
});

test("the shape of the layer selected is changed, and nothing else of the file", async () => {
  const { told, tool, layer, outline, written } = await open();
  expect(told.outline?.layers).toBe(true);
  // what lies on top comes first
  expect(told.outline?.entries.map((e) => e.label)).toEqual(["sun", "wall"]);
  outline().go(layer("wall").id);
  expect(tool("fill").value).toMatchObject({ type: "color", is: "#aabbcc" });
  const { value } = tool("fill");
  if (value?.type === "color") value.set("#ff0000");
  expect(tool("fill").value).toMatchObject({ is: "#ff0000" });
  tool("raise").run?.();
  expect(told.outline?.entries.map((e) => e.label)).toEqual(["wall", "sun"]);
  tool("lower").run?.();
  expect(written()).toBe(DRAWING.replace("#aabbcc", "#ff0000"));
});

test("a shape is doubled, removed, and all of it taken back", async () => {
  const { told, tool, layer, outline } = await open();
  outline().go(layer("sun").id);
  tool("duplicate").run?.();
  expect(told.outline?.entries).toHaveLength(3);
  tool("remove").run?.();
  expect(told.outline?.entries).toHaveLength(2);
  tool("undo").run?.();
  tool("undo").run?.();
  expect(told.outline?.entries.map((e) => e.label)).toEqual(["sun", "wall"]);
  expect(tool("undo").enabled).toBe(false);
  tool("redo").run?.();
  expect(told.outline?.entries).toHaveLength(3);
});

test("a locked shape is selected and not changed", async () => {
  const { tool, layer, outline } = await open();
  outline().lock(layer("sun").id, true);
  outline().go(layer("sun").id);
  expect(tool("remove").enabled).toBe(false);
  outline().lock(layer("sun").id, false);
  expect(tool("remove").enabled).toBe(true);
});

test("the keys move the shape, and Escape lets go of the tool, then of the shape", async () => {
  const { made, tool, layer, outline, written } = await open();
  const over = made.element.querySelector("[role=application]") as SVGElement;
  const key = (key: string, more = {}) =>
    over.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...more }));
  outline().go(layer("sun").id);
  key("ArrowRight");
  key("ArrowDown", { shiftKey: true });
  tool("line").run?.();
  key("Escape");
  expect(tool("select").pressed).toBe(true);
  expect(tool("remove").enabled).toBe(true);
  key("Escape");
  expect(tool("remove").enabled).toBe(false);
  expect(written()).toContain('<circle id="sun" cx="81" cy="20" r="5"/>');
});

test("another's change is shown, and isn't ours to take back", async () => {
  const { made, told, tool, layer, outline } = await open();
  outline().go(layer("sun").id);
  made.update?.({
    text: DRAWING.replace('<circle id="sun" cx="80" cy="10" r="5"/>', ""),
    uri: "resource://notes/a.svg",
  });
  await vi.waitFor(() => expect(told.outline?.entries).toHaveLength(1));
  expect(tool("undo").enabled).toBe(false);
  expect(tool("remove").enabled).toBe(false);
});

test("who only reads has the zoom and the layers, and no tool that changes", async () => {
  const { told } = await open(DRAWING, { locked: "yes" });
  expect(told.tools?.map((t) => t.id)).toEqual(["zoom"]);
  expect(told.outline?.entries).toHaveLength(2);
  expect(told.outline?.hide).toBeUndefined();
});

test("a new file is an empty page, and what is no drawing says so", async () => {
  const { tool } = await open("");
  expect(tool("rectangle")).toBeDefined();
  let render: ComponentRender<DrawingEditorProps> | undefined;
  activate({ define: (_: string, made: never) => (render = made) } as never);
  const made = render?.({ text: "<svg><rect>", uri: "x" }, {
    write: vi.fn(),
  } as unknown as InstanceContext) as ClientElement;
  expect(made.element.querySelector("[role=status]")?.textContent).toMatch(/no drawing/);
});

test("the file is drawn in a frame that runs and loads nothing", async () => {
  const { frame } = await open(
    DRAWING.replace("</svg>", "<script>parent.hacked = true</script></svg>"),
  );
  expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
  const policy = frame.contentDocument?.querySelector("meta[http-equiv]")?.getAttribute("content");
  expect(policy).toContain("default-src 'none'");
  expect(policy).not.toContain("script-src");
  expect((globalThis as { hacked?: boolean }).hacked).toBeUndefined();
});
