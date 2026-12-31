// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.host/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

test("reads the list stored in the format before state", async () => {
  const one = serverInstance(server, { items: ["milk"] });
  expect(await one.call("list")).toEqual(["milk"]);
  expect(await one.call("add", " eggs ")).toEqual(["milk", "eggs"]);
  expect(one.stored()).toEqual({ items: ["milk", "eggs"] });
  expect(await one.call("finish", "milk", true)).toEqual(["eggs"]);
  expect(one.stored()).toEqual({ items: ["eggs"], done: ["milk"] });
  expect(await serverInstance(server).call("list")).toEqual([]);
});
