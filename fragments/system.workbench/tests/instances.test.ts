// Seam 1: views opened as instances (`"multiple": true`: one editor tab per file), the panel a
// view's component gets, the close veto, and the four commands fragments drive the workbench with
// through system.commands' bus (`open-view`, `close-view`, `update-view`, `list-views`).
import { createMemoryProfile } from "@statewalker/kernel.core";
import { describe, expect, it } from "vitest";
import {
  instanceId,
  layoutKey,
  parseInstanceId,
  type ViewPanel,
  WorkbenchError,
} from "../src/index.js";
import { ext, fragment, platform } from "./helpers.js";

const FILES = "org.example.files";
const EDITOR = `${FILES}/editor`;
const TREE = `${FILES}/tree`;

const files = () =>
  fragment(FILES, [
    ext("views", { id: "editor", title: "Editor", multiple: true, icon: "file-text" }),
    ext("views", { id: "tree", title: "Explorer", zone: "left", icon: "files" }),
  ]);

const empty = { center: [], left: [], right: [], bottom: [] };

describe("instance identities", () => {
  it("are the view id, '#', and the encoded instance, read back by parseInstanceId", () => {
    const id = instanceId(EDITOR, "file:///browser/a b#c.md");
    expect(id).toBe(`${EDITOR}#${encodeURIComponent("file:///browser/a b#c.md")}`);
    expect(parseInstanceId(id)).toEqual({ view: EDITOR, instance: "file:///browser/a b#c.md" });
    expect(parseInstanceId(TREE)).toEqual({ view: TREE });
  });
});

describe("the views point's new fields", () => {
  it("lists a view's `multiple` and `icon`", async () => {
    const { workbench } = await platform([files()]);
    expect(workbench.view(EDITOR)).toMatchObject({ multiple: true, icon: "file-text" });
    expect(workbench.view(TREE)).toMatchObject({ multiple: false, icon: "files" });
  });
});

describe("instances", () => {
  it("open one tab per instance, with its input and title; opening it again activates it", async () => {
    const { workbench } = await platform([files()]);
    const a = workbench.open(EDITOR, undefined, {
      instance: "file:///a.md",
      input: { uri: "file:///a.md" },
      title: "a.md",
    });
    const b = workbench.open(EDITOR, undefined, { instance: "file:///b.md", title: "b.md" });
    expect(a).toBe(instanceId(EDITOR, "file:///a.md"));
    expect(workbench.opened()).toEqual([a, b]);
    expect(workbench.layout().active).toBe(b);
    expect(workbench.title(a)).toBe("a.md");
    expect(workbench.input(a)).toEqual({ uri: "file:///a.md" });
    expect(workbench.open(EDITOR, undefined, { instance: "file:///a.md", title: "A" })).toBe(a);
    expect(workbench.opened()).toEqual([a, b]);
    expect(workbench.layout().active).toBe(a);
    expect(workbench.title(a)).toBe("A");
    expect(workbench.zoneOf(a)).toBe("center");
  });

  it("a plain `open(view)` of an open view leaves the active view alone; with options it activates", async () => {
    const { workbench } = await platform([files()]);
    workbench.open(TREE);
    const a = workbench.open(EDITOR, undefined, { instance: "a" });
    workbench.open(TREE);
    expect(workbench.layout().active).toBe(a);
    workbench.open(TREE, undefined, {});
    expect(workbench.layout().active).toBe(TREE);
  });

  it("refuse an instance of a view that is not `multiple`", async () => {
    const { workbench } = await platform([files()]);
    expect(() => workbench.open(TREE, undefined, { instance: "x" })).toThrow(WorkbenchError);
    expect(workbench.opened()).toEqual([]);
  });

  it("close, move and list by their identity", async () => {
    const { workbench } = await platform([files()]);
    const a = workbench.open(EDITOR, undefined, { instance: "a", title: "a.md" });
    workbench.open(TREE);
    workbench.move(a, "right");
    expect(workbench.layout().zones).toEqual({ ...empty, left: [TREE], right: [a] });
    expect(workbench.openViews()).toEqual([
      { id: TREE, view: TREE, title: "Explorer", zone: "left", dirty: false },
      { id: a, view: EDITOR, instance: "a", title: "a.md", zone: "right", dirty: false },
    ]);
    workbench.close(a);
    expect(workbench.opened()).toEqual([TREE]);
  });

  it("are re-keyed in place by update: same zone and place, new identity, input and title", async () => {
    const { workbench } = await platform([files()]);
    const a = workbench.open(EDITOR, undefined, { instance: "a", input: { uri: "a" } });
    const b = workbench.open(EDITOR, undefined, { instance: "b" });
    const renamed = workbench.update(a, { instance: "c", input: { uri: "c" }, title: "c.md" });
    expect(renamed).toBe(instanceId(EDITOR, "c"));
    expect(workbench.opened()).toEqual([renamed, b]);
    expect(workbench.input(renamed)).toEqual({ uri: "c" });
    expect(workbench.title(renamed)).toBe("c.md");
    expect(workbench.previousId(renamed)).toBe(a);
    expect(workbench.update(b, { title: "B" })).toBe(b);
    expect(workbench.title(b)).toBe("B");
    expect(() => workbench.update(instanceId(EDITOR, "gone"), {})).toThrow(WorkbenchError);
  });

  it("refuse to re-key a tab onto an identity already open, which keeps both tabs", async () => {
    const { workbench } = await platform([files()]);
    const a = workbench.open(EDITOR, undefined, { instance: "a" });
    const b = workbench.open(EDITOR, undefined, { instance: "b" });
    workbench.panel(b).setDirty(true);
    expect(() => workbench.update(a, { instance: "b" })).toThrow(
      expect.objectContaining({ kind: "already-open" }),
    );
    expect(workbench.opened()).toEqual([a, b]);
    expect(workbench.isDirty(b)).toBe(true);
  });

  // statewalker/statewalker-platform#147: re-keying a tab never moves the active view; the dock
  // follows the model (apps/notes' workbench-focus e2e test checks the dock).
  it("keep the active view through update: another view stays active, a re-keyed active one follows", async () => {
    const { workbench, bus } = await platform([files()]);
    const a = workbench.open(EDITOR, undefined, { instance: "a" });
    workbench.open(TREE);
    workbench.setActive(TREE);
    const b = workbench.update(a, { instance: "b" });
    expect(workbench.layout().active).toBe(TREE);
    await expect(bus.call("system.workbench/list-views", {})).resolves.toMatchObject({
      active: TREE,
    });
    expect(workbench.panel(TREE).isActive()).toBe(true);
    workbench.setActive(b);
    const c = workbench.update(b, { instance: "c" });
    expect(workbench.layout().active).toBe(c);
    expect(workbench.panel(c).isActive()).toBe(true);
  });

  it("come back after a reload with their input and title", async () => {
    const profile = createMemoryProfile();
    const first = await platform([files()], {}, { profile });
    const a = first.workbench.open(EDITOR, undefined, {
      instance: "file:///a.md",
      input: { uri: "file:///a.md" },
      title: "a.md",
    });
    expect(profile.get(layoutKey("desktop"))).toEqual({
      version: 1,
      zones: { ...empty, center: [a] },
      active: a,
      instances: { [a]: { input: { uri: "file:///a.md" }, title: "a.md" } },
    });
    const second = await platform([files()], {}, { profile });
    expect(second.workbench.opened()).toEqual([a]);
    expect(second.workbench.title(a)).toBe("a.md");
    expect(second.workbench.input(a)).toEqual({ uri: "file:///a.md" });
    second.workbench.close(a);
    expect(profile.get(layoutKey("desktop"))).toEqual({ version: 1, zones: empty });
  });
});

describe("views opened to the side", () => {
  it("sit in the centre, beside the others, saved as such; moving one back clears it", async () => {
    const profile = createMemoryProfile();
    const { workbench, bus } = await platform([files()], {}, { profile });
    const a = workbench.open(EDITOR, undefined, { instance: "a" });
    const { id: b } = await bus.call<{ id: string }>("system.workbench/open-view", {
      view: EDITOR,
      instance: "b",
      side: true,
    });
    expect(workbench.layout().zones.center).toEqual([a, b]);
    expect(workbench.isSide(b)).toBe(true);
    expect(workbench.isSide(a)).toBe(false);
    expect(profile.get(layoutKey("desktop"))).toMatchObject({ side: [b] });
    const reloaded = await platform([files()], {}, { profile });
    expect(reloaded.workbench.isSide(b)).toBe(true);
    workbench.move(b, "center", undefined, { side: false });
    expect(workbench.isSide(b)).toBe(false);
    workbench.open(EDITOR, undefined, { instance: "a", side: true });
    expect(workbench.isSide(a)).toBe(true);
    workbench.move(a, "right");
    expect(workbench.layout().side).toBeUndefined();
  });
});

describe("the panel a view gets", () => {
  it("carries the identity, the input, live, and sets the tab's title and dirty mark", async () => {
    const { workbench } = await platform([files()]);
    const a = workbench.open(EDITOR, undefined, { instance: "a", input: { uri: "a" } });
    const panel: ViewPanel = workbench.panel(a);
    expect(panel).toMatchObject({ id: a, viewId: EDITOR, instance: "a", input: { uri: "a" } });
    workbench.update(a, { input: { uri: "a", line: 3 } });
    expect(panel.input).toEqual({ uri: "a", line: 3 });
    panel.setTitle("a.md");
    panel.setDirty(true);
    expect(workbench.title(a)).toBe("a.md");
    expect(workbench.isDirty(a)).toBe(true);
    expect(workbench.openViews()[0]).toMatchObject({ title: "a.md", dirty: true });
    const tree = workbench.panel(TREE);
    workbench.open(TREE);
    tree.setTitle("Files");
    expect(workbench.title(TREE)).toBe("Files");
  });

  it("knows whether it is active and tells when that changes", async () => {
    const { workbench } = await platform([files()]);
    const a = workbench.open(EDITOR, undefined, { instance: "a" });
    const panel = workbench.panel(a);
    const heard: boolean[] = [];
    const stop = panel.onDidChangeActive((active) => heard.push(active));
    expect(panel.isActive()).toBe(true);
    workbench.open(TREE);
    expect(panel.isActive()).toBe(false);
    workbench.setActive(a);
    stop();
    workbench.setActive(TREE);
    expect(heard).toEqual([false, true]);
  });

  it("may veto its close; requestClose asks, close does not", async () => {
    const { workbench } = await platform([files()]);
    const a = workbench.open(EDITOR, undefined, { instance: "a" });
    let keep = true;
    const stop = workbench.panel(a).onWillClose(async () => !keep);
    await expect(workbench.requestClose(a)).resolves.toBe(false);
    expect(workbench.opened()).toEqual([a]);
    keep = false;
    await expect(workbench.requestClose(a)).resolves.toBe(true);
    expect(workbench.opened()).toEqual([]);
    await expect(workbench.requestClose(a)).resolves.toBe(false);
    stop();
    workbench.open(EDITOR, undefined, { instance: "a" });
    keep = true;
    await expect(workbench.requestClose(a)).resolves.toBe(true);
  });

  it("sets context keys the `when` context of the active view (or a targeted one) carries", async () => {
    const { workbench } = await platform([files()]);
    const a = workbench.open(EDITOR, undefined, { instance: "a" });
    workbench.panel(a).setContext({ line: 3, column: 7, language: "markdown" });
    workbench.open(TREE);
    workbench.panel(TREE).setContext({ selection: "file:///x" });
    expect(workbench.whenContext()).toEqual({
      activeView: TREE,
      selection: "file:///x",
    });
    workbench.setActive(a);
    expect(workbench.whenContext()).toEqual({
      activeView: EDITOR,
      activeInstance: "a",
      line: 3,
      column: 7,
      language: "markdown",
    });
    expect(workbench.whenContext({ target: TREE })).toEqual({
      view: TREE,
      activeView: EDITOR,
      activeInstance: "a",
      selection: "file:///x",
    });
    workbench.panel(a).setContext({ line: undefined });
    expect(workbench.whenContext()).toMatchObject({ column: 7 });
    expect(workbench.whenContext()).not.toHaveProperty("line");
  });
});

describe("the view commands on the bus", () => {
  it("open, update, list and close views for any fragment", async () => {
    const { bus } = await platform([files()]);
    const { id } = await bus.call<{ id: string }>("system.workbench/open-view", {
      view: EDITOR,
      instance: "file:///a.md",
      input: { uri: "file:///a.md" },
      title: "a.md",
    });
    expect(id).toBe(instanceId(EDITOR, "file:///a.md"));
    await bus.call("system.workbench/open-view", { view: TREE });
    await expect(bus.call("system.workbench/list-views", {})).resolves.toEqual({
      active: TREE,
      views: [
        {
          id,
          view: EDITOR,
          instance: "file:///a.md",
          input: { uri: "file:///a.md" },
          title: "a.md",
          zone: "center",
          dirty: false,
        },
        { id: TREE, view: TREE, title: "Explorer", zone: "left", dirty: false },
      ],
    });
    const renamed = await bus.call<{ id: string }>("system.workbench/update-view", {
      id,
      instance: "file:///b.md",
      title: "b.md",
    });
    expect(renamed.id).toBe(instanceId(EDITOR, "file:///b.md"));
    await expect(bus.call("system.workbench/close-view", { id: renamed.id })).resolves.toEqual({
      closed: true,
    });
    await expect(bus.call("system.workbench/close-view", { id: renamed.id })).resolves.toEqual({
      closed: false,
    });
  });

  it("run the close veto", async () => {
    const { bus, workbench } = await platform([files()]);
    const { id } = await bus.call<{ id: string }>("system.workbench/open-view", {
      view: EDITOR,
      instance: "a",
    });
    workbench.panel(id).onWillClose(() => false);
    await expect(bus.call("system.workbench/close-view", { id })).resolves.toEqual({
      closed: false,
    });
    expect(workbench.opened()).toEqual([id]);
  });

  it("are left out of the chrome (they need input, or answer fragments)", async () => {
    const { workbench } = await platform([files()]);
    const commands = workbench.palette().map((p) => p.command);
    for (const c of ["open-view", "close-view", "update-view", "list-views"])
      expect(commands).not.toContain(`system.workbench/${c}`);
  });
});
