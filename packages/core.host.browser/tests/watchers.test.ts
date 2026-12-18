// The browser host's watcher (statewalker-root#857), checked where there is no browser: OPFS and
// the FileSystemObserver are fakes. Where the browser has a FileSystemObserver, an `opfs` storage
// is observed recursively and each batch of records becomes one batch of paths ("unknown": the
// observer lost track, "/" reports everything); without one, the host cannot watch (undefined:
// the caller scans).

import { watchFiles } from "@statewalker/core.app-runtime";
import { afterEach, expect, test, vi } from "vitest";
import "../src/backends.js";

type Callback = (records: unknown[], observer: unknown) => void;
const observed: { handle: unknown; options: unknown; callback: Callback }[] = [];
let disconnected = 0;

class FakeObserver {
  #callback: Callback;
  constructor(callback: Callback) {
    this.#callback = callback;
  }
  async observe(handle: unknown, options: unknown) {
    observed.push({ handle, options, callback: this.#callback });
  }
  disconnect() {
    disconnected++;
  }
}

const opfsRoot = { name: "", getDirectoryHandle: async (name: string) => ({ name }) };

afterEach(() => {
  vi.unstubAllGlobals();
  observed.length = 0;
  disconnected = 0;
});

test("an opfs storage is observed where FileSystemObserver exists", async () => {
  vi.stubGlobal("FileSystemObserver", FakeObserver);
  vi.stubGlobal("navigator", { storage: { getDirectory: async () => opfsRoot } });
  const batches: string[][] = [];
  const stop = await watchFiles({ backend: "opfs", root: "notes" }, {} as never, (paths) =>
    batches.push(paths),
  );
  expect(stop).toBeTypeOf("function");
  expect(observed).toEqual([
    { handle: { name: "pm-notes" }, options: { recursive: true }, callback: expect.any(Function) },
  ]);
  const callback = observed[0]?.callback as Callback;
  callback(
    [
      { type: "modified", relativePathComponents: ["docs", "a.md"] },
      { type: "moved", relativePathComponents: ["b.md"], relativePathMovedFrom: ["old.md"] },
    ],
    {},
  );
  callback([{ type: "unknown", relativePathComponents: [] }], {});
  expect(batches).toEqual([["/docs/a.md", "/b.md", "/old.md"], ["/"]]);
  stop?.();
  expect(disconnected).toBe(1);
});

test("without FileSystemObserver the browser host cannot watch: undefined", async () => {
  vi.stubGlobal("navigator", { storage: { getDirectory: async () => opfsRoot } });
  expect(await watchFiles({ backend: "opfs", root: "notes" }, {} as never, () => {})).toBe(
    undefined,
  );
});
