// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

test("reads the recent notes stored in the format before state", async () => {
  const one = serverInstance(server, { recent: ["resource://notes/a.md"] });
  expect(await one.call("list")).toEqual(["resource://notes/a.md"]);
  expect(await one.call("opened", "resource://notes/b.md")).toEqual([
    "resource://notes/b.md",
    "resource://notes/a.md",
  ]);
  expect(one.stored()).toEqual({ recent: ["resource://notes/b.md", "resource://notes/a.md"] });
});
