// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

test("reads the active builds stored in the format before state", async () => {
  const one = serverInstance(server, { "active/site": "job-1" });
  expect(await one.call("active", "site")).toBe("job-1");
  expect(await one.call("active", "other")).toBeNull();
  await one.call("ended", "site", "job-0");
  expect(await one.call("active", "site")).toBe("job-1");
  await one.call("ended", "site", "job-1");
  expect(one.stored()).toEqual({});
});
