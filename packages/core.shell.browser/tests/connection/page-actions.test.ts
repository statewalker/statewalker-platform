// @vitest-environment node
// A menu item whose page part is "copy" (statewalker-root#831, N3a): the page runs its command and
// writes the text it answers (`text`, else `uri`) to the clipboard, so Copy in the notes and Copy
// Path in the files reach the clipboard, not only a notification. An error becomes one.

import { afterEach, beforeEach, expect, test, vi } from "vitest";

const rt = vi.fn();
const write = vi.fn(async (_uri: string, _bytes: Uint8Array) => {});
vi.mock("../../src/connection/platform.js", () => ({
  rt: (...a: unknown[]) => rt(...a),
  content: { write: (uri: string, bytes: Uint8Array) => write(uri, bytes) },
}));
const { runPageItem, uploadFiles } = await import("../../src/connection/page-actions.js");

const writeText = vi.fn(async (_: string) => {});
beforeEach(() => {
  rt.mockReset();
  write.mockReset();
  writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(() => vi.restoreAllMocks());

const settled = () => new Promise((r) => setTimeout(r, 0));

test("runs the command and copies the text it answers", async () => {
  rt.mockResolvedValue({ text: "the code is 42" });
  expect(
    runPageItem({ command: "org.statewalker.notes/copy", args: { id: "n1" }, page: "copy" }),
  ).toBe(true);
  await settled();
  expect(rt).toHaveBeenCalledWith("run", "org.statewalker.notes/copy", { id: "n1" });
  expect(writeText).toHaveBeenCalledWith("the code is 42");
});

test("copies a URI when the answer has no text (Copy Path), with the context menu's entry", async () => {
  rt.mockResolvedValue({ uri: "resource://notes/a.md" });
  runPageItem({ command: "system.files/copy-path", page: "copy" }, "resource://notes/a.md");
  await settled();
  expect(rt).toHaveBeenCalledWith("run", "system.files/copy-path", {
    uri: "resource://notes/a.md",
  });
  expect(writeText).toHaveBeenCalledWith("resource://notes/a.md");
});

test("a refused copy becomes a notification", async () => {
  rt.mockResolvedValueOnce({ text: "x" }).mockResolvedValueOnce(undefined);
  writeText.mockRejectedValueOnce(new Error("Document is not focused"));
  runPageItem({ command: "org.statewalker.notes/copy", page: "copy" });
  await settled();
  await settled();
  expect(rt).toHaveBeenLastCalledWith("run", "system.workbench/notify", {
    level: "error",
    message: "Document is not focused",
  });
});

test("where ClipboardItem exists the write starts in the click, its text promised (Safari)", async () => {
  let answer: (v: unknown) => void = () => {};
  rt.mockReturnValue(new Promise((r) => (answer = r)));
  const written: { items: unknown[] }[] = [];
  const write = vi.fn(async (items: unknown[]) => void written.push({ items }));
  class Item {
    constructor(readonly parts: Record<string, Promise<Blob>>) {}
  }
  Object.defineProperty(globalThis, "ClipboardItem", { value: Item, configurable: true });
  Object.defineProperty(navigator, "clipboard", {
    value: { write, writeText },
    configurable: true,
  });
  try {
    runPageItem({ command: "system.files/copy-path", page: "copy" }, "resource://a/b.md");
    expect(write).toHaveBeenCalledTimes(1); // before the command answered
    answer({ uri: "resource://a/b.md" });
    const item = written[0]?.items[0] as Item;
    expect(await (await item.parts["text/plain"])?.text()).toBe("resource://a/b.md");
    expect(writeText).not.toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(globalThis, "ClipboardItem");
  }
});

test("no clipboard (an insecure origin) is said plainly", async () => {
  rt.mockResolvedValueOnce({ text: "x" }).mockResolvedValueOnce(undefined);
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
  runPageItem({ command: "org.statewalker.notes/copy", page: "copy" });
  await settled();
  await settled();
  expect(rt).toHaveBeenLastCalledWith("run", "system.workbench/notify", {
    level: "error",
    message: "This page has no clipboard (it needs https or localhost)",
  });
});

test("a small file goes in the command; a large one is written where the command says it waits", async () => {
  const MB = 1024 * 1024;
  const files = [
    { name: "film.mov", file: new Blob([new Uint8Array(9 * MB)]) },
    { name: "a.txt", file: new Blob(["a"]) },
    { name: "lost.bin", file: new Blob([new Uint8Array(8 * MB)]) },
    { name: "b.bin", file: new Blob([new Uint8Array(8 * MB)]) },
  ];
  rt.mockImplementation(async (_: string, command: string) =>
    command === "system.files/upload"
      ? {
          waiting: ["lost.bin", "b.bin"].map((name) => ({ name, uri: `resource://notes/${name}` })),
        }
      : undefined,
  );
  write.mockImplementation(async (uri: string) => {
    if (uri.endsWith("lost.bin")) throw new Error("no room");
  });
  await uploadFiles("system.files/upload", { uri: "resource://notes" }, files);
  expect(rt.mock.calls[0]).toEqual([
    "run",
    "system.files/upload",
    {
      uri: "resource://notes",
      files: [
        { name: "film.mov", size: 9 * MB },
        { name: "a.txt", base64: btoa("a") },
        { name: "lost.bin", size: 8 * MB },
        { name: "b.bin", size: 8 * MB },
      ],
    },
  ]);
  // the one that fails is told by its name, and the next one still comes
  expect(write.mock.calls.map(([uri, bytes]) => [uri, bytes.length])).toEqual([
    ["resource://notes/lost.bin", 8 * MB],
    ["resource://notes/b.bin", 8 * MB],
  ]);
  expect(rt.mock.calls.slice(1)).toEqual([
    ["run", "system.workbench/notify", { level: "error", message: "lost.bin: no room" }],
  ]);
});
