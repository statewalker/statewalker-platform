// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and the run loop is one small seam (`localRunner`): one run at a time per key, the
// next waiting, later submissions joining it.

import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";
import { localRunner } from "../src/runner.js";

test("the fragment is org.statewalker.build, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.build");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => v.id);
  expect(keys.length).toBeGreaterThan(0);
  for (const key of keys) expect(String(key).startsWith(`${api.ID}/`), String(key)).toBe(true);
});

test("the runner: one run per key at a time; submissions while one waits join it", async () => {
  const runner = localRunner();
  const order: string[] = [];
  let release = () => {};
  const first = runner.submit({
    key: "k",
    run: () =>
      new Promise<void>((r) => {
        order.push("first");
        release = r;
      }),
  });
  const second = runner.submit({ key: "k", run: async () => void order.push("second") });
  const third = runner.submit({ key: "k", run: async () => void order.push("third") });
  const other = runner.submit({ key: "other", run: async () => void order.push("other") });
  await other;
  expect(runner.busy("k")).toBe(true);
  release();
  await Promise.all([first, second, third]);
  // the waiting run took the newest job; the first ran alone, the other key beside it
  expect(order).toEqual(["first", "other", "third"]);
  expect(runner.busy("k")).toBe(false);
});
