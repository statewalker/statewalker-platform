// A page's own tabs of files: what each shows, its history, and what the runtime is told.

import { PageTabs as TellTabs } from "@statewalker/system.workbench/api";
import { beforeEach, expect, it, vi } from "vitest";
import { keptTabs, PageTabs, type Tab } from "../../src/shell/tabs.js";

const at = (name: string) => `editor:resource://w/${name}`;
const uri = (name: string) => `resource://w/${name}`;

/** A runtime with the files `a.md` to `d.md`, whose editors open at once. */
function start(files = ["a.md", "b.md", "c.md", "d.md"]) {
  const open = new Set<string>();
  const listeners = new Set<(id: string) => void>();
  const say = (id: string) => {
    for (const l of [...listeners]) l(id);
  };
  let unused: string[] = [];
  const models = new Map<string, object>();
  const client = {
    surface: (id: string) => (open.has(id) ? ({ id } as never) : undefined),
    model: (id: string) => models.get(id),
    onChange: (l: (id: string) => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
  const close = vi.fn(async (id: string) => {
    open.delete(id);
    say(id);
  });
  const run = vi.fn(async (command: string, args: object) => {
    if (command === TellTabs.id) return { unused, free: [...open], asked: 7 };
    const { uri: file, editor } = args as { uri: string; editor?: string };
    if (!files.some((f) => uri(f) === file)) throw new Error(`${file} was not found`);
    const surfaceId = `editor:${file}${editor ? `#${editor}` : ""}`;
    open.add(surfaceId);
    return { surfaceId };
  });
  const stored = vi.fn();
  const tabs = new PageTabs(stored);
  tabs.opensWith("system.files/open");
  tabs.connect({ page: "p1", run, close, client: client as never });
  const shown = () => tabs.all().map((t) => t.surfaceId);
  const drop = (name: string) => files.splice(files.indexOf(name), 1);
  return {
    tabs,
    run,
    close,
    open,
    stored,
    shown,
    drop,
    models,
    unused: (ids: string[]) => {
      unused = ids;
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

it("shows a file in the tab that has it, or in a new one", () => {
  const { tabs, shown } = start();
  const a = tabs.show(at("a.md"));
  const b = tabs.show(at("b.md"));
  expect(tabs.wanted()).toBe(b);
  expect(tabs.show(at("a.md"))).toBe(a);
  expect(tabs.wanted()).toBe(a);
  tabs.inFront(a);
  expect(tabs.wanted()).toBeUndefined();
  // two tabs may show one file; the last one in front is taken
  const again = tabs.show(at("a.md"), { another: true });
  tabs.inFront(again);
  expect(shown()).toEqual([at("a.md"), at("b.md"), at("a.md")]);
  expect(tabs.show(at("a.md"))).toBe(again);
});

it("follows a link in its tab, and goes back and forward", async () => {
  const { tabs, shown } = start();
  const tab = tabs.show(at("a.md"));
  await tabs.open(uri("b.md"), { from: tab });
  await tabs.open(uri("c.md"), { from: tab });
  expect(shown()).toEqual([at("c.md")]);
  await tabs.go(tab, "back");
  await tabs.go(tab, "back");
  expect(shown()).toEqual([at("a.md")]);
  await tabs.go(tab, "back"); // nothing before it
  expect(shown()).toEqual([at("a.md")]);
  await tabs.go(tab, "forward");
  expect(shown()).toEqual([at("b.md")]);
  expect(tabs.canGo(tab, "forward")).toBe(true);
  // another way from here: what was ahead goes
  await tabs.open(uri("d.md"), { from: tab });
  expect(tabs.canGo(tab, "forward")).toBe(false);
  expect(tabs.get(tab)?.back).toEqual([at("a.md"), at("b.md")]);
  // a link to the note itself is no step
  await tabs.open(uri("d.md"), { from: tab });
  expect(tabs.get(tab)?.back).toHaveLength(2);
});

it("goes to the tab that has the file, for what is opened from a view beside (platform#1105)", async () => {
  const { tabs, shown } = start();
  const offer = tabs.show(at("a.md"));
  const budget = tabs.show(at("b.md"));
  expect(await tabs.open(uri("a.md"), { from: budget, found: true })).toBe(offer);
  expect(shown()).toEqual([at("a.md"), at("b.md")]);
  expect(tabs.wanted()).toBe(offer);
  // a file no tab has takes the place of the one in front
  expect(await tabs.open(uri("c.md"), { from: budget, found: true })).toBe(budget);
  expect(shown()).toEqual([at("a.md"), at("c.md")]);
  await tabs.open(uri("a.md"), { from: budget, newTab: true, found: true });
  expect(shown()).toEqual([at("a.md"), at("c.md"), at("a.md")]);
});

it("keeps the editor chosen for the file, for what is opened from a view beside", async () => {
  const { tabs, shown } = start();
  const chosen = tabs.show(`${at("a.md")}#x/source`);
  const other = tabs.show(at("b.md"));
  expect(await tabs.open(uri("a.md"), { from: other, found: true })).toBe(chosen);
  expect(shown()).toEqual([`${at("a.md")}#x/source`, at("b.md")]);
  // a link in a text opens in the editor of such files
  await tabs.open(uri("a.md"), { from: other });
  expect(shown()).toEqual([`${at("a.md")}#x/source`, at("a.md")]);
});

it("opens a link in a new tab when asked, and without a tab to open it in", async () => {
  const { tabs, shown } = start();
  const tab = tabs.show(at("a.md"));
  await tabs.open(uri("b.md"), { from: tab, newTab: true });
  await tabs.open(uri("c.md"));
  expect(shown()).toEqual([at("a.md"), at("b.md"), at("c.md")]);
  await expect(tabs.open(uri("no.md"), { from: tab })).rejects.toThrow("not found");
  expect(shown()[0]).toBe(at("a.md"));
});

it("finds where a section is, the file being open already", async () => {
  const { tabs, run } = start();
  run.mockResolvedValueOnce({ surfaceId: at("a.pdf"), place: { page: 3 } } as never);
  expect(await tabs.placeOf(uri("a.pdf"), "page-3")).toEqual({ page: 3, section: "page-3" });
  expect(run).toHaveBeenLastCalledWith("system.files/open", {
    uri: uri("a.pdf"),
    section: "page-3",
    focus: false,
    reveal: false,
  });
  run.mockRejectedValueOnce(new Error("gone"));
  expect(await tabs.placeOf(uri("a.pdf"), "x")).toEqual({ section: "x" });
});

it("forgets a place whose file is no more", async () => {
  const { tabs, shown, drop } = start();
  const tab = tabs.show(at("a.md"));
  await tabs.open(uri("b.md"), { from: tab });
  await tabs.open(uri("c.md"), { from: tab });
  drop("b.md");
  await expect(tabs.go(tab, "back")).rejects.toThrow("not found");
  expect(shown()).toEqual([at("c.md")]);
  await tabs.go(tab, "back");
  expect(shown()).toEqual([at("a.md")]);
});

it("goes back to the editor a place was open in", async () => {
  const { tabs, run } = start();
  const tab = tabs.show(`${at("a.md")}#x/source`);
  await tabs.open(uri("b.md"), { from: tab });
  await tabs.go(tab, "back");
  expect(run).toHaveBeenCalledWith("system.files/open", {
    uri: uri("a.md"),
    editor: "x/source",
    reveal: false,
    focus: false,
  });
  expect(tabs.get(tab)?.surfaceId).toBe(`${at("a.md")}#x/source`);
});

it("follows a moved file, in the histories too, and drops the tabs of a closed one", async () => {
  const { tabs, shown } = start();
  const tab = tabs.show(at("a.md"));
  await tabs.open(uri("b.md"), { from: tab });
  const other = tabs.show(at("a.md"));
  tabs.moved(at("a.md"), at("new.md"));
  expect(tabs.get(tab)?.back).toEqual([at("new.md")]);
  expect(shown()).toEqual([at("b.md"), at("new.md")]);
  tabs.gone(at("new.md"));
  expect(tabs.get(other)).toBeUndefined();
  expect(shown()).toEqual([at("b.md")]);
});

it("tells the runtime what it shows, and closes what no page shows any more", async () => {
  const { tabs, run, close, open, unused } = start();
  const tab = tabs.show(at("a.md"));
  open.add(at("a.md"));
  await tabs.open(uri("b.md"), { from: tab });
  unused([at("a.md"), at("b.md"), at("elsewhere.md")]);
  await tabs.tell();
  expect(run).toHaveBeenLastCalledWith(TellTabs.id, { page: "p1", open: [at("b.md")] });
  // not the one shown, nor one this page does not have
  expect(close.mock.calls).toEqual([[at("a.md")]]);
  // an editor closing now is opened again, not found open
  const back = tabs.go(tab, "back");
  await back;
  expect(open.has(at("a.md"))).toBe(true);
  expect(tabs.get(tab)?.surfaceId).toBe(at("a.md"));
});

it("leaves an editor open whose file changed elsewhere, until that is answered", async () => {
  const { tabs, models, close, unused, open } = start();
  open.add(at("a.md"));
  unused([at("a.md")]);
  models.set(at("a.md"), { text: "mine", conflict: [{ message: "Changed elsewhere" }] });
  await tabs.tell();
  expect(close).not.toHaveBeenCalled();
  models.set(at("a.md"), { text: "mine", conflict: [] });
  await tabs.tell();
  expect(close).toHaveBeenCalledWith(at("a.md"));
});

it("says that it leaves, with what it showed", () => {
  const { tabs, run } = start();
  tabs.show(at("a.md"));
  tabs.leave();
  expect(run).toHaveBeenLastCalledWith(TellTabs.id, {
    page: "p1",
    open: [at("a.md")],
    leaving: true,
  });
});

it("opens the kept tabs' editors again; a tab whose file is no more goes", async () => {
  const { tabs, open, shown } = start();
  const tab = (id: string, name: string): Tab => ({
    id,
    surfaceId: at(name),
    back: [],
    forward: [],
  });
  tabs.restore([tab("1", "a.md"), tab("2", "gone.md"), tab("3", "b.md")]);
  await tabs.reopen();
  expect(shown()).toEqual([at("a.md"), at("b.md")]);
  expect([...open]).toEqual([at("a.md"), at("b.md")]);
  expect(tabs.wanted()).toBeUndefined();
});

it("keeps a window's tabs, and the last ones for a new window", () => {
  expect(keptTabs.load("me/files")).toBeUndefined();
  const tab: Tab = { id: "1", surfaceId: at("a.md"), back: [at("b.md")], forward: [] };
  keptTabs.save("me/files", [tab]);
  sessionStorage.clear(); // a new window
  expect(keptTabs.load("me/files")).toEqual([tab]);
  localStorage.setItem("statewalker.tabs:me/files", JSON.stringify([{ id: 1 }, tab]));
  expect(keptTabs.load("me/files")).toEqual([tab]);
  localStorage.setItem("statewalker.tabs:me/files", "{");
  expect(keptTabs.load("me/files")).toBeUndefined();
});

it("opens files from a pane in one tab, without a history, and says where the keys go", async () => {
  const { tabs, run, shown } = start();
  const first = await tabs.openFrom("pane-1", uri("a.md"));
  expect(run).toHaveBeenCalledWith("system.files/open", {
    uri: uri("a.md"),
    focus: false,
    reveal: false,
  });
  expect(tabs.wanted()).toBe(first);
  expect(tabs.keysTo(first as string)).toBe("pane-1");
  // said once: the tab brought back later moves no keys
  expect(tabs.keysTo(first as string)).toBeUndefined();

  // the next file takes its place, and is given the keys when asked
  expect(await tabs.openFrom("pane-1", uri("b.md"), { focus: true })).toBe(first);
  expect(tabs.keysTo(first as string)).toBe(first);
  expect(shown()).toEqual([at("b.md")]);
  expect(tabs.canGo(first, "back")).toBe(false);

  // one more tab when asked; then the last one is replaced, and a file shown already is found
  const more = await tabs.openFrom("pane-1", uri("c.md"), { newTab: true });
  expect(shown()).toEqual([at("b.md"), at("c.md")]);
  expect(await tabs.openFrom("pane-1", uri("d.md"))).toBe(more);
  expect(await tabs.openFrom("pane-1", uri("b.md"))).toBe(first);
  // the other pane has its own
  expect(await tabs.openFrom("pane-2", uri("a.md"))).not.toBe(first);
  expect(shown()).toEqual([at("b.md"), at("d.md"), at("a.md")]);
});

it("tells of each file opened, not of those shown again, nor of Back", async () => {
  const { tabs } = start();
  const told = vi.fn();
  tabs.onOpened(told);
  tabs.show(at("d.md"));
  expect(told).not.toHaveBeenCalled();
  const tab = (await tabs.open(uri("a.md"))) as string;
  expect(told).toHaveBeenLastCalledWith(tab, false);
  await tabs.open(uri("b.md"), { from: tab });
  expect(told).toHaveBeenLastCalledWith(tab, true);
  await tabs.open(uri("b.md"), { from: tab });
  expect(told).toHaveBeenLastCalledWith(tab, false);
  told.mockClear();
  await tabs.go(tab, "back");
  expect(told).not.toHaveBeenCalled();
  const opposite = await tabs.openFrom("pane", uri("c.md"));
  expect(told).toHaveBeenLastCalledWith(opposite, false);
});
