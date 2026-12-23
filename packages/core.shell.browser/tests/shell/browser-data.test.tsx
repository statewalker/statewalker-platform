// What this browser keeps: measured from its stores, shown by what losing it costs, protected on
// demand, and its files copied without replacing any.

import { Toaster } from "@statewalker/core.ui.view-shadcn";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type BrowserStores,
  copyBrowserFiles,
  measureBrowserData,
} from "../../src/shell/browser-data.js";
import { BrowserDataSettings, sizeText } from "../../src/shell/browser-data-settings.js";

type Tree = { [name: string]: string | Tree };

/** A file's text whose write the browser refuses, as its Safe Browsing does. */
const BLOCKED = "blocked";

/** A directory handle over a plain tree; as on a disk, a name it refuses is an error. */
function dir(tree: Tree, name = ""): FileSystemDirectoryHandle {
  const child = (key: string) => {
    const node = tree[key];
    return typeof node === "object" ? dir(node, key) : file(key);
  };
  const file = (key: string) => ({
    kind: "file",
    name: key,
    getFile: async () => {
      const text = String(tree[key]);
      return {
        size: text.length,
        stream: () => ({
          pipeTo: async (out: { put(t: string): void }) => {
            if (text === BLOCKED)
              throw Object.assign(new Error("Blocked by Safe Browsing."), { name: "AbortError" });
            out.put(text);
          },
        }),
      };
    },
    createWritable: async () => ({
      put(text: string) {
        tree[key] = text;
      },
    }),
  });
  return {
    kind: "directory",
    name,
    async *entries() {
      for (const key of Object.keys(tree)) yield [key, child(key)];
    },
    async getDirectoryHandle(key: string) {
      tree[key] ??= {};
      return child(key);
    },
    async getFileHandle(key: string) {
      if (/[?*:|<>"]/.test(key)) throw new TypeError("Name is not allowed.");
      tree[key] ??= "";
      return child(key);
    },
  } as unknown as FileSystemDirectoryHandle;
}

const local = (items: Record<string, string>) => ({
  length: Object.keys(items).length,
  key: (i: number) => Object.keys(items)[i] ?? null,
  getItem: (k: string) => items[k] ?? null,
});

const stores = (tree: Tree, over: Partial<BrowserStores> = {}): BrowserStores => ({
  storage: {
    getDirectory: async () => dir(tree),
    estimate: async () => ({ usage: 100, quota: 1000 }),
    persisted: async () => false,
    persist: async () => true,
  },
  local: local({ "statewalker.layout:x": "{}", "statewalker.vault-passkey:abc": "k" }),
  folders: async () => ["docs", "notes"],
  ...over,
});

describe("measureBrowserData", () => {
  it("tells the files, the applications' data and the rest apart", async () => {
    const data = await measureBrowserData(
      stores({
        "pm-page-files": { "a.md": "12345", sub: { "b.md": "123" } },
        "pm-notes": { "c.md": "12" },
        template: { db: "1234567890" },
      }),
    );
    const bytes = Object.fromEntries(data.parts.map((p) => [p.kind, p.bytes]));
    expect(bytes).toMatchObject({ files: 10, applications: 10, other: 80 });
    expect(data.parts.find((p) => p.kind === "folders")).toMatchObject({
      recovery: "again",
      count: 2,
    });
    expect(data.parts.find((p) => p.kind === "passkeys")?.count).toBe(1);
    expect(data.used).toBe(data.parts.reduce((n, p) => n + p.bytes, 0));
    expect(data).toMatchObject({ quota: 1000, persisted: false });
  });

  it("shows what it can when a store is refused", async () => {
    const refuse = () => Promise.reject(new Error("refused"));
    const data = await measureBrowserData(
      stores(
        {},
        {
          storage: { getDirectory: refuse, estimate: refuse, persisted: refuse, persist: refuse },
          folders: refuse,
        },
      ),
    );
    expect(data.parts.map((p) => p.kind)).toEqual(["settings", "passkeys"]);
    expect(data.quota).toBeUndefined();
    expect(data.persisted).toBeUndefined();
  });
});

it("copies the files into a new folder and replaces nothing", async () => {
  const target: Tree = { "browser-files-2026-12-22": { "mine.txt": "keep" } };
  const from = stores({
    "pm-page-files": { sub: { "b.md": "hello" } },
    "pm-files": { "c.md": "tab" },
    template: { db: "not a file of the person's" },
  });
  const done = await copyBrowserFiles(dir(target), new Date(2026, 11, 22), from);
  expect(done).toEqual({ folder: "browser-files-2026-12-22-2", files: 2, skipped: [] });
  expect(target).toEqual({
    "browser-files-2026-12-22": { "mine.txt": "keep" },
    "browser-files-2026-12-22-2": {
      files: { sub: { "b.md": "hello" } },
      "files-in-tab": { "c.md": "tab" },
    },
  });
});

it("copies every file it can: under a name the disk takes, none over another, past one that fails", async () => {
  const target: Tree = {};
  const done = await copyBrowserFiles(
    dir(target),
    new Date(2026, 11, 22),
    stores({
      "pm-page-files": {
        "What next?.md": "1",
        "README.md": "2",
        "Readme.md": "3",
        Notes: { "a.md": "4" },
        notes: { "a.md": "5" },
        "blocked.exe": BLOCKED,
        "z.md": "6",
      },
    }),
  );
  expect(done).toEqual({
    folder: "browser-files-2026-12-22",
    files: 6,
    skipped: ["files/blocked.exe"],
  });
  expect(Object.values(target)[0]).toMatchObject({
    files: {
      "What next_.md": "1",
      "README.md": "2",
      "Readme (2).md": "3",
      Notes: { "a.md": "4" },
      "notes (2)": { "a.md": "5" },
      "z.md": "6",
    },
  });
});

it("writes sizes in the page's language", () => {
  expect(sizeText(1536, "en")).toBe("1.5 kB");
  expect(sizeText(1536, "de")).toBe("1,5 kB");
  expect(sizeText(352 * 1024 * 1024, "en")).toBe("352 MB");
});

describe("the settings group", () => {
  const storage = {
    getDirectory: async () => dir({ "pm-page-files": { "a.md": "12345" } }),
    estimate: async () => ({ usage: 900, quota: 1000 }),
    persisted: async () => false,
    persist: vi.fn(async () => false),
  };
  beforeEach(() =>
    Object.defineProperty(navigator, "storage", { value: storage, configurable: true }),
  );
  afterEach(() => {
    Reflect.deleteProperty(navigator, "storage");
    Reflect.deleteProperty(window, "showDirectoryPicker");
    storage.persist.mockReset();
  });

  it("warns when nearly full, and says what the browser answers", async () => {
    storage.persist.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<BrowserDataSettings />);
    expect(await screen.findByText(/nearly full/)).toBeTruthy();
    expect(screen.getByText("Lost if the browser clears it")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Protect This Data" }));
    fireEvent.click(await screen.findByRole("button", { name: "Ask Again" }));
    expect(await screen.findByText(/^Protected:/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask Again" })).toBeNull();
  });

  it("offers a copy only where the browser can pick a folder", async () => {
    const { unmount } = render(<BrowserDataSettings />);
    await screen.findByText("Files");
    expect(screen.queryByRole("button", { name: /Save a Copy/ })).toBeNull();
    unmount();
    const target: Tree = {};
    Object.assign(window, { showDirectoryPicker: async () => dir(target) });
    render(
      <>
        <BrowserDataSettings />
        <Toaster />
      </>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Save a Copy/ }));
    await waitFor(() => expect(screen.getByText(/^Files saved in browser-files-/)).toBeTruthy());
    expect(Object.values(target)).toEqual([{ files: { "a.md": "12345" } }]);
  });

  it("says which files were not saved, also when the browser aborted their write", async () => {
    storage.getDirectory = async () => dir({ "pm-page-files": { "a.exe": BLOCKED, "b.md": "1" } });
    Object.assign(window, { showDirectoryPicker: async () => dir({}) });
    render(
      <>
        <BrowserDataSettings />
        <Toaster />
      </>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Save a Copy/ }));
    expect(await screen.findByText(/: 1\. Not saved: 1 \(files\/a\.exe\)$/)).toBeTruthy();
  });

  it("says nothing when the person closes the picker", async () => {
    const abort = Object.assign(new Error("closed"), { name: "AbortError" });
    Object.assign(window, { showDirectoryPicker: () => Promise.reject(abort) });
    render(<BrowserDataSettings />);
    const button = await screen.findByRole("button", { name: /Save a Copy/ });
    fireEvent.click(button);
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText(/The copy stopped/)).toBeNull();
  });
});
