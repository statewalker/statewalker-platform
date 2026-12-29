// @vitest-environment jsdom
// Files of the computer dropped on a folder (statewalker-platform#580): their names are settled
// once, then they are sent in uploads of a bounded size.

import { beforeEach, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][] }));
let names: Record<string, string> = {};
vi.mock("@statewalker/core.shell.browser/connection", () => ({
  run: async (command: { id: string }, args: Record<string, unknown>) => {
    sent.calls.push([command.id.split("/")[1] ?? "", args]);
    return { folder: "resource://notes/docs", names };
  },
  rt: async (_: string, id: string, args: Record<string, unknown>) =>
    void sent.calls.push([id.split("/")[1] ?? "", args]),
  notifyError: (e: unknown) => {
    throw e;
  },
}));
const { batches, takeFiles } = await import("../client/drop-files.js");

const MB = 1024 * 1024;
const sized = (path: string, size: number) => ({ path, file: { size } as File });
beforeEach(() => {
  sent.calls.length = 0;
});

it("cuts what is dropped into uploads of 8 MB, a larger file alone", () => {
  const files = [sized("a", 5 * MB), sized("b", 2 * MB), sized("c", 2 * MB), sized("d", 50 * MB)];
  expect(batches([...files, sized("e", 1)]).map((b) => b.map((f) => f.path))).toEqual([
    ["a", "b"],
    ["c"],
    ["d"],
    ["e"],
  ]);
  expect(batches(Array.from({ length: 450 }, (_, i) => sized(`${i}`, 1)))).toHaveLength(3);
});

it("sends each file under the name it got, and none that is left out", async () => {
  names = { "a.txt": "a copy.txt", photos: "photos" };
  // jsdom has neither a DataTransfer nor folders: entries as a browser gives them
  const entry = (name: string, inside?: unknown[]) => {
    let left = inside ? [inside, []] : [];
    return {
      ...{ name, isDirectory: !!inside },
      file: (ok: (f: unknown) => void) =>
        ok({ size: 1, arrayBuffer: async () => new TextEncoder().encode(name).buffer }),
      createReader: () => ({
        readEntries: (ok: (e: unknown[]) => void) => {
          const [some = [], ...rest] = left;
          left = rest;
          ok(some);
        },
      }),
    };
  };
  const dropped = [
    entry("a.txt"),
    entry("skipped.txt"),
    entry("photos", [entry("b.jpg"), entry("empty", [])]),
  ];
  const items = dropped.map((e) => ({ kind: "file", webkitGetAsEntry: () => e }));
  takeFiles((_, english) => english)(
    { items } as unknown as DataTransfer,
    "resource://notes/docs/x.md",
  );
  await vi.waitFor(() => expect(sent.calls).toHaveLength(2));
  expect(sent.calls).toEqual([
    [
      "place-files",
      {
        uri: "resource://notes/docs/x.md",
        files: ["a.txt", "skipped.txt", "photos/b.jpg"],
        folders: ["photos", "photos/empty"],
      },
    ],
    [
      "upload",
      {
        uri: "resource://notes/docs",
        files: [
          { name: "a copy.txt", base64: btoa("a.txt") },
          { name: "photos/b.jpg", base64: btoa("b.jpg") },
        ],
        folders: ["photos", "photos/empty"],
        onClash: "replace",
      },
    ],
  ]);
});
