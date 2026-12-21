// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

test("reads the peers stored in the format before state", async () => {
  const one = serverInstance(server, { peers: ["p1"] });
  expect(await one.call("list")).toEqual(["p1"]);
  expect(await one.call("expose", "p2")).toEqual(["p1", "p2"]);
  expect(await one.call("unexpose", "p1")).toEqual(["p2"]);
  expect(one.stored()).toEqual({ peers: ["p2"] });
});
