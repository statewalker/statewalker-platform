// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

test("reads the count stored in the format before state", async () => {
  const one = serverInstance(server, { count: 3 });
  expect(await one.call("count")).toBe(3);
  expect(await one.call("add", 2)).toBe(5);
  expect(one.stored()).toEqual({ count: 5 });
  await expect(one.call("add", 0.5)).rejects.toThrow(/State "count"/);
  expect(one.stored()).toEqual({ count: 5 });
});
