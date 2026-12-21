// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

test("reads the count and the last name stored in the format before state", async () => {
  const one = serverInstance(server, { count: 4, last: "Ada" });
  expect(await one.call("greetings")).toEqual({ count: 4, last: "Ada" });
  expect(await one.call("greet", "Bo")).toBe(5);
  expect(one.stored()).toEqual({ count: 5, last: "Bo" });
  expect(await serverInstance(server).call("greetings")).toEqual({ count: 0, last: null });
});
