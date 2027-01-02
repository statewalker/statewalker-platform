// What the editor gives the page to draw: which tools there are for what is selected, and the steps
// they make. They are tried on a drawing, so a step that it refuses fails here.

import type { EditorTool } from "@statewalker/core.sdk/client";
import { expect, test, vi } from "vitest";
import { type Offered, outlineOf, propertiesOf, toolsOf } from "../client/tools.js";
import type { Step } from "../src/api.js";
import { partsIn, selectedOf } from "../src/hand.js";
import { LABELS } from "../src/labels.js";
import { runStep } from "../src/model/edits.js";
import { boundsOf } from "../src/model/kinds.js";
import { Scene } from "../src/model/scene.js";
import type { HandModel } from "../src/views.js";

const box = (id: string, x: number, more: object = {}): Step => ({
  do: "create",
  id,
  kind: "rectangle",
  x,
  y: 0,
  style: { fill: "#ff4f00" },
  props: { w: 100, h: 60 },
  ...more,
});

function editor(ids: string[], more: Partial<Offered> = {}) {
  const scene = new Scene();
  for (const step of [box("a", 0, { name: "Wall" }), box("b", 300), box("c", 600)])
    runStep(scene, step);
  const run = vi.fn((action: string, context?: object) => {
    if (action !== "edit") return;
    const { steps } = context as { steps: Step[] };
    for (const step of steps) runStep(scene, step);
  });
  const offered = (): Offered => ({
    t: (key, params = {}) =>
      LABELS[key].replace(/\{(\w+)\}/g, (all, name) => String(params[name] ?? all)),
    hand: { selected: selectedOf(scene, ids), ids, list: partsIn(scene) } as HandModel,
    reading: false,
    shapes: false,
    kinds: [],
    tool: "select",
    zoom: 1,
    run,
    take: vi.fn(),
    zoomTo: vi.fn(),
    fit: vi.fn(),
    go: vi.fn(),
    next: { fill: "#dbe9ff" },
    look: vi.fn(),
    remove: vi.fn(),
    ...more,
  });
  const set = (tool: EditorTool | undefined, to: string) => {
    if (!tool?.value) throw new Error("no value");
    (tool.value.set as (to: string) => void)(to);
  };
  return {
    ids,
    scene,
    run,
    offered,
    tool: (id: string) => toolsOf(offered()).find((t) => t.id === id) as EditorTool,
    names: () => toolsOf(offered()).map((t) => t.id),
    fields: () => propertiesOf(offered())?.fields.map((f) => f.id),
    setTool: (id: string, to: string) =>
      set(
        toolsOf(offered()).find((t) => t.id === id),
        to,
      ),
    setField: (id: string, to: string) =>
      set(
        propertiesOf(offered())?.fields.find((f) => f.id === id),
        to,
      ),
    box: (id: string) => {
      const node = scene.get(id);
      return node && boundsOf(node, scene);
    },
  };
}

test("the tools of shapes wait for one; several are grouped, a group is taken apart", () => {
  expect(editor([]).tool("remove").enabled).toBe(false);
  const one = editor(["a"]);
  expect(one.tool("remove").enabled).toBe(true);
  expect(one.names()).not.toContain("grouped");
  const two = editor(["a", "b"]);
  two.tool("grouped").run?.();
  const group = two.scene.get("a")?.parent as string;
  two.ids.splice(0, 2, group);
  // colours are those of its shapes
  expect(two.names()).not.toContain("fill");
  two.tool("ungroup").run?.();
  expect(two.scene.get("a")?.parent).toBeNull();
});

test("whoever only reads has the zoom, and nothing to change", () => {
  const reader = editor(["a"], { reading: true });
  expect(reader.names()).toEqual(["zoom"]);
  expect(propertiesOf(reader.offered())).toBeUndefined();
  expect(outlineOf(reader.offered())?.hide).toBeUndefined();
  expect(editor(["a"], { hand: undefined }).names()).toEqual(["zoom"]);
});

test("a colour is set, and a line that had none gets a width", () => {
  const { setTool, scene } = editor(["a"]);
  setTool("fill", "#00ff00");
  setTool("stroke", "#111111");
  expect(scene.get("a")?.style).toMatchObject({ fill: "#00ff00", stroke: "#111111", width: 2 });
});

test("the exact values: a place, a size, a turn, and what isn't a number is left alone", () => {
  const { setField, box, scene, run, offered } = editor(["a"]);
  expect(propertiesOf(offered())?.of).toBe("Wall");
  setField("x", "50");
  setField("w", "200,5");
  expect(box("a")).toMatchObject({ x: 50, w: 200.5, h: 60 });
  setField("opacity", "40 %");
  expect(scene.get("a")?.style?.opacity).toBe(0.4);
  const { length } = run.mock.calls;
  setField("w", "wide");
  setField("w", "-3");
  setField("h", "");
  expect(run.mock.calls).toHaveLength(length);
  setField("turn", "90°");
  expect(box("a")?.w).toBeCloseTo(60);
});

test("several shapes are aligned, and have no size of their own", () => {
  const { setField, fields, box, offered } = editor(["a", "b"]);
  expect(propertiesOf(offered())?.of).toBe("2 Shapes");
  expect(fields()).not.toContain("w");
  setField("align", "left");
  expect(box("b")).toMatchObject({ x: 0 });
});

test("the layers: those on top first, hidden and locked by themselves", () => {
  const { offered, scene } = editor(["b"]);
  const outline = () => outlineOf(offered());
  expect(outline()?.entries.map((e) => e.label)).toEqual(["Rectangle", "Rectangle", "Wall"]);
  expect(outline()?.active).toBe("b");
  outline()?.hide?.("a", true);
  outline()?.lock?.("b", true);
  outline()?.move?.("a", "up");
  expect(scene.get("a")?.hidden).toBe(true);
  expect(outline()?.entries.map((e) => e.id)).toEqual(["c", "a", "b"]);
  // what is locked is not changed
  expect(propertiesOf(offered())).toBeUndefined();
});

test("a file of very many shapes has the tools of areas and lines, and no layers", () => {
  const { names, offered } = editor(["a"], { shapes: true });
  for (const no of ["text", "arrow", "ink", "raise", "newLayer"]) expect(names()).not.toContain(no);
  for (const its of ["select", "rectangle", "path", "cutOut", "duplicate", "remove"])
    expect(names()).toContain(its);
  expect(outlineOf(offered())?.hide).toBeUndefined();
});
