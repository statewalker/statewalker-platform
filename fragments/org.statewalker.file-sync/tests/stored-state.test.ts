// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

const share = { id: "s1", project: "notes", peer: "p2", mode: "read", at: 1, grant: "ab" };
const join = { project: "shared", url: "httpeers://p2/u/rt/s1", peer: "p2", at: 2, grant: "cd" };

test("reads the shares and joins stored in the format before state", async () => {
  const one = serverInstance(server, { shares: [share], joins: [join] });
  expect(await one.call("shares")).toEqual([share]);
  expect(await one.call("joins")).toEqual([join]);
  expect(await one.call("removeShare", "s1")).toEqual([]);
  expect(one.stored()).toEqual({ shares: [], joins: [join] });
  await expect(one.call("putShare", { ...share, mode: "admin" })).rejects.toThrow(/State "shares"/);
});
