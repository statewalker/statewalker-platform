// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

test("reads the grant and its revision stored in the format before state", async () => {
  const grant = { folder: "resource://notes/demo", commands: ["org.example/run"], network: [] };
  const one = serverInstance(server, { grant, revision: 2 });
  expect(await one.call("grant")).toEqual({ grant, revision: 2 });
  expect(await serverInstance(server).call("grant")).toEqual({
    grant: { commands: [], network: [] },
    revision: 0,
  });
  await expect(one.call("setGrant", { commands: "all" })).rejects.toThrow(/State "grant"/);
  expect(one.stored()).toEqual({ grant, revision: 2 });
});
