// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.host/testing";
import { expect, test, vi } from "vitest";
import { server } from "../src/server.js";

const snapshot = { id: "a3", kind: "answer", title: "Why", at: 5, answers: [] };

test("reads the snapshots stored in the format before state", async () => {
  const one = serverInstance(server, { "snapshots/next": 3, "snapshot/alice/a3": snapshot });
  expect(await one.call("snapshots", "alice")).toEqual([
    { id: "a3", kind: "answer", title: "Why", at: 5, count: 0 },
  ]);
  expect(await one.call("snapshot", "alice", "a3")).toEqual(snapshot);
  expect(await one.call("saveSnapshot", "alice", "report", "More", [])).toEqual({ id: "a4" });
  expect(one.stored()["snapshots/next"]).toBe(4);
  expect(await one.call("deleteSnapshot", "alice", "a3")).toBe("Why");
  expect(one.stored()["snapshot/alice/a3"]).toBeUndefined();
  expect(await one.call("restoreSnapshot", "alice", "a3")).toBe(true);
  expect(await one.call("snapshot", "alice", "a3")).toEqual(snapshot);
  // a day after it was removed it is gone
  await one.call("deleteSnapshot", "alice", "a3");
  vi.useFakeTimers({ now: one.alarm() as number });
  await one.call("alarm");
  expect(await one.call("restoreSnapshot", "alice", "a3")).toBe(false);
  vi.useRealTimers();
});
