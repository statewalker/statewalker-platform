// The adapter rules the scenario does not show.

import { describe, expect, test } from "vitest";
import type { Adaptable } from "../src/model/adaptable.ts";
import { Registry } from "../src/model/registry.ts";
import { adapterToken } from "../src/model/tokens.ts";
import { type Project, parseUri, Workspace } from "../src/model/workspace.ts";

const workspace = () => new Workspace({ id: "t/w", registry: new Registry(), projects: ["p"] });
const at = (ws: Workspace, uri: string) => ws.resolve(uri) as Adaptable;

const Render = adapterToken<string>("x/render");
const Locale = adapterToken<string>("x/locale");
const Obj = adapterToken<{ n: number }>("x/obj");

describe("adapter lookup", () => {
  test("priority, MIME condition, and a provider declining with undefined", () => {
    const ws = workspace();
    ws.registry.add({ id: Render.id, level: "resource", source: "a", create: () => "plain" });
    ws.registry.add({
      id: Render.id,
      level: "resource",
      source: "b",
      priority: 10,
      mime: ["text/markdown"],
      create: () => "fancy",
    });
    ws.registry.add({
      id: Render.id,
      level: "resource",
      source: "c",
      priority: 20,
      create: () => undefined,
    });
    expect(at(ws, "resource://p/a.md").get(Render)).toBe("fancy");
    expect(at(ws, "resource://p/a.txt").get(Render)).toBe("plain");
  });

  test("a provider takes resources by MIME type or by name ending (either)", () => {
    const ws = workspace();
    const Viewer = adapterToken<string>("x/viewer");
    ws.registry.add({
      id: Viewer.id,
      level: "resource",
      source: "a",
      mime: ["image/*"],
      extensions: [".DRAWIO", ".excalidraw"],
      create: () => "viewer",
    });
    expect(at(ws, "resource://p/x.png").get(Viewer)).toBe("viewer"); // by type
    expect(at(ws, "resource://p/y.drawio").get(Viewer)).toBe("viewer"); // by name, any case
    expect(at(ws, "resource://p/z.excalidraw").get(Viewer)).toBe("viewer");
    expect(at(ws, "resource://p/note.md").get(Viewer)).toBeUndefined();
  });

  test("walks up resource -> project -> workspace; a closer provider wins", () => {
    const ws = workspace();
    ws.registry.add({ id: Locale.id, level: "workspace", source: "rt", create: () => "en" });
    const r = at(ws, "resource://p/a.md");
    expect(r.get(Locale)).toBe("en");
    ws.registry.add({
      id: Locale.id,
      level: "project",
      source: "rt",
      create: (p) => `fr for ${(p as Project).name}`,
    });
    expect(r.get(Locale), "the registry changed: the cached answer is dropped").toBe("fr for p");
  });

  test("adapters are cached per handle until the registry changes", () => {
    const ws = workspace();
    let made = 0;
    const off = ws.registry.add({
      id: Obj.id,
      level: "resource",
      source: "a",
      create: () => ({ n: ++made }),
    });
    const r = at(ws, "resource://p/a.md");
    expect(r.get(Obj)).toBe(r.get(Obj));
    off();
    expect(r.get(Obj)).toBeUndefined();
    expect(made).toBe(1);
  });

  test("require names the missing adapter and the handle", () => {
    expect(() => at(workspace(), "resource://p/a.md").require(Obj)).toThrow(
      'No adapter "x/obj" on resource://p/a.md',
    );
  });
});

test("memo recomputes after the resource changes", () => {
  const r = workspace().resource("resource://p/a.md");
  let n = 0;
  expect(r.memo("k", () => ++n)).toBe(1);
  expect(r.memo("k", () => ++n)).toBe(1);
  r.changed();
  expect(r.memo("k", () => ++n)).toBe(2);
});

test("URI forms", () => {
  expect(parseUri("workspace://alice/notes")).toEqual({ kind: "workspace", id: "alice/notes" });
  expect(parseUri("resource+thumb://photos/a/b.png?w=64")).toEqual({
    kind: "view",
    project: "photos",
    path: "a/b.png",
    view: "thumb",
    params: { w: "64" },
  });
  expect(workspace().resource("resource://p/x.png").view("thumb", { w: "64" }).uri).toBe(
    "resource+thumb://p/x.png?w=64",
  );
});
