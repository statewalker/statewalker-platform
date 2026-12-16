// The explorer's state over a composite FilesApi of memory mounts (src/explorer-model.ts): the
// first mount expanded on start, folders listed on expand, errors kept, the selection, the
// clipboard and the expanded folders following moves, the mounts changing under it.

import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { describe, expect, it } from "vitest";
import {
  composeFiles,
  ExplorerModel,
  type ExplorerState,
  type ExplorerStorage,
  listFolder,
  type MountInfo,
} from "../src/index.js";

const encoder = new TextEncoder();

async function memory(files: Record<string, string>): Promise<MemFilesApi> {
  const api = new MemFilesApi();
  for (const [path, text] of Object.entries(files)) await api.write(path, [encoder.encode(text)]);
  return api;
}

const mount = (id: string, extra: Partial<MountInfo> = {}): MountInfo => ({
  id,
  title: id.toUpperCase(),
  backend: "memory",
  status: "ready",
  ...extra,
});

async function setup() {
  const a = await memory({
    "/notes/todo.md": "# todo",
    "/notes/deep/x.txt": "x",
    "/readme.md": "hi",
    "/.hidden": "secret",
  });
  const b = await memory({ "/b.txt": "b" });
  const storage: ExplorerStorage = {
    files: composeFiles([
      { id: "a", files: a },
      { id: "b", files: b },
    ]),
    mounts: [mount("a"), mount("b")],
  };
  return { a, b, storage };
}

const names = (state: ExplorerState, uri: string) => state.children.get(uri)?.map((e) => e.name);

describe("listFolder", () => {
  it("lists a folder, folders first, hidden entries only when asked, MIME types by name", async () => {
    const { storage } = await setup();
    const entries = await listFolder(storage.files, "file:///a");
    expect(entries.map((e) => e.name)).toEqual(["notes", "readme.md"]);
    expect(entries[1]).toMatchObject({ kind: "file", size: 2, mimeType: "text/markdown" });
    const all = await listFolder(storage.files, "file:///a", { showHidden: true });
    expect(all.map((e) => e.name)).toEqual(["notes", ".hidden", "readme.md"]);
  });

  it("refuses what is missing or a file", async () => {
    const { storage } = await setup();
    await expect(listFolder(storage.files, "file:///a/nope")).rejects.toThrow(/does not exist/);
    await expect(listFolder(storage.files, "file:///a/readme.md")).rejects.toThrow(
      /is not a folder/,
    );
  });
});

describe("ExplorerModel", () => {
  it("starts with the mounts as roots, the first one expanded and listed", async () => {
    const { storage } = await setup();
    const model = new ExplorerModel({ storage });
    const seen: ExplorerState[] = [];
    const off = model.observe((s) => seen.push(s));
    await model.start();
    await model.start();
    const state = model.getState();
    expect(state.roots).toEqual(["file:///a", "file:///b"]);
    expect([...state.expanded]).toEqual(["file:///a"]);
    expect(names(state, "file:///a")).toEqual(["notes", "readme.md"]);
    expect(seen.length).toBeGreaterThan(0);
    off();
  });

  it("expands, collapses and toggles folders; a folder that cannot be listed keeps its error", async () => {
    const { storage } = await setup();
    const model = new ExplorerModel({ storage });
    await model.start();
    await model.expand("file:///a/notes");
    expect(names(model.getState(), "file:///a/notes")).toEqual(["deep", "todo.md"]);
    model.collapse("file:///a/notes");
    expect(model.getState().expanded.has("file:///a/notes")).toBe(false);
    await model.toggle("file:///a/notes");
    expect(model.getState().expanded.has("file:///a/notes")).toBe(true);
    await model.expand("file:///a/gone");
    expect(model.getState().errors.get("file:///a/gone")).toMatch(/does not exist/);
    model.collapseAll();
    expect(model.getState().expanded.size).toBe(0);
  });

  it("reads the listing options and the storage at each listing", async () => {
    const { storage } = await setup();
    let showHidden = false;
    const model = new ExplorerModel({ storage: () => storage, listing: () => ({ showHidden }) });
    await model.start();
    expect(names(model.getState(), "file:///a")).not.toContain(".hidden");
    showHidden = true;
    await model.refresh();
    expect(names(model.getState(), "file:///a")).toContain(".hidden");
  });

  it("lists shown folders again when they change, not the others", async () => {
    const { a, storage } = await setup();
    const model = new ExplorerModel({ storage });
    await model.start();
    await a.write("/new.txt", [encoder.encode("n")]);
    model.changed(["file:///a", "file:///b/elsewhere"]);
    await expect.poll(() => names(model.getState(), "file:///a")).toContain("new.txt");
    expect(model.getState().children.has("file:///b/elsewhere")).toBe(false);
  });

  it("reveals an entry: its folders expanded, it selected", async () => {
    const { storage } = await setup();
    const model = new ExplorerModel({ storage });
    await model.start();
    await model.reveal("file:///a/notes/deep/x.txt");
    const state = model.getState();
    expect(state.selected).toBe("file:///a/notes/deep/x.txt");
    expect(state.expanded.has("file:///a/notes/deep")).toBe(true);
    expect(names(state, "file:///a/notes/deep")).toEqual(["x.txt"]);
  });

  it("follows a move: expanded folders, selection and clipboard re-keyed; a removal drops them", async () => {
    const { storage } = await setup();
    const model = new ExplorerModel({ storage });
    await model.start();
    await model.reveal("file:///a/notes/deep/x.txt");
    model.setClipboard({ uris: ["file:///a/notes/todo.md", "file:///a/readme.md"], mode: "cut" });
    const folders = model.entryMoved("file:///a/notes", "file:///a/papers");
    expect(folders).toEqual(["file:///a", "file:///a"]);
    let state = model.getState();
    expect(state.selected).toBe("file:///a/papers/deep/x.txt");
    expect(state.expanded.has("file:///a/papers/deep")).toBe(true);
    expect(state.clipboard?.uris).toEqual(["file:///a/papers/todo.md", "file:///a/readme.md"]);
    model.entryMoved("file:///a/papers");
    state = model.getState();
    expect(state.selected).toBeUndefined();
    expect(state.clipboard?.uris).toEqual(["file:///a/readme.md"]);
    model.entryMoved("file:///a/readme.md");
    expect(model.getState().clipboard).toBeUndefined();
  });

  it("keeps the drop target and the selection, telling observers only of changes", async () => {
    const { storage } = await setup();
    const model = new ExplorerModel({ storage });
    let calls = 0;
    model.observe(() => calls++);
    model.select("file:///a/readme.md");
    model.select("file:///a/readme.md");
    model.setDropTarget("file:///b");
    model.setDropTarget("file:///b");
    expect(calls).toBe(2);
    expect(model.getState()).toMatchObject({
      selected: "file:///a/readme.md",
      dropTarget: "file:///b",
    });
  });

  it("follows the mounts: a mount gone or unavailable drops what was under it", async () => {
    const { storage } = await setup();
    let current = storage;
    const model = new ExplorerModel({ storage: () => current });
    model.setMounts([]); // before start: nothing
    expect(model.getState().roots).toEqual([]);
    await model.start();
    await model.expand("file:///b");
    model.select("file:///b/b.txt");
    const unavailable = mount("b", { status: "unavailable", reason: "offline" });
    current = { ...storage, mounts: [mount("a"), unavailable] };
    model.setMounts(current.mounts);
    let state = model.getState();
    expect(state.roots).toEqual(["file:///a", "file:///b"]);
    expect(state.expanded.has("file:///b")).toBe(false);
    expect(state.children.has("file:///b")).toBe(false);
    expect(state.selected).toBe("file:///b/b.txt");
    await model.expand("file:///b");
    expect(model.getState().errors.get("file:///b")).toBe("B is unavailable: offline");
    current = { ...storage, mounts: [mount("a")] };
    model.setMounts(current.mounts);
    state = model.getState();
    expect(state.roots).toEqual(["file:///a"]);
    expect(state.selected).toBeUndefined();
    expect(state.errors.size).toBe(0);
  });

  // statewalker/statewalker-platform#161: after a reload, a contributed mount (S3) appears once the
  // contributed mounts are resolved; a folder in it is waited for, not refused at once.
  it("waits for the mounts to settle before refusing a folder in a mount not known yet", async () => {
    const { storage } = await setup();
    let current: ExplorerStorage = { ...storage, mounts: [mount("a")] };
    let settle!: () => void;
    const settled = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const model = new ExplorerModel({ storage: () => current, settled: () => settled });
    await model.start();
    const expanding = model.expand("file:///b");
    // The contributed mount resolves a moment later.
    await new Promise((r) => setTimeout(r, 20));
    current = storage;
    settle();
    await expanding;
    expect(names(model.getState(), "file:///b")).toEqual(["b.txt"]);
    expect(model.getState().errors.has("file:///b")).toBe(false);
    // Settled and still unknown: refused.
    await model.expand("file:///c");
    expect(model.getState().errors.get("file:///c")).toMatch(/no mount holds/);
  });

  it("names an unavailable mount by its label (the title in the interface language)", async () => {
    const { storage } = await setup();
    const current = {
      ...storage,
      mounts: [mount("a"), mount("b", { status: "unavailable", reason: "offline" })],
    };
    const model = new ExplorerModel({ storage: current, label: (m) => `Mount ${m.id}` });
    await model.start();
    await model.expand("file:///b");
    expect(model.getState().errors.get("file:///b")).toBe("Mount b is unavailable: offline");
  });
});
