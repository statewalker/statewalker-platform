// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged.

import { serverInstance } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { placedRuns } from "../src/runs.js";
import { server } from "../src/server.js";

test("reads the library set, the agents and the placed runs stored in the format before state", async () => {
  const one = serverInstance(server, {
    library: "tests",
    agents: "model",
    seq: 3,
    "run-object/r0002": true,
    "run-object/r0003": true,
    "requests-told": ["r0002/a/k/1"],
    "job-agent/r0002": "agent-1",
  });
  expect(await one.call("settings")).toEqual({ library: "tests", agents: "model" });
  expect(placedRuns(one.ctx as never)).toEqual(["r0002", "r0003"]);
  expect(await serverInstance(server).call("settings")).toEqual({ library: "apps" });
});
