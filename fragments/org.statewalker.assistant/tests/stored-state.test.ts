// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.host/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

const said = { role: "user", text: "hi", at: 1 };

test("reads the members' transcripts stored in the format before state", async () => {
  const one = serverInstance(server, { "events/alice": [said] });
  expect(await one.call("events", "alice")).toEqual([said]);
  expect(await one.call("events", "bob")).toEqual([]);
  await one.call("append", "alice", [{ ...said, role: "agent" }]);
  expect(one.stored()["events/alice"]).toHaveLength(2);
  await expect(one.call("append", "alice", [{ ...said, role: "nobody" }])).rejects.toThrow(
    /State "events\/alice"/,
  );
});

test("the runtime's own transcript is kept under `own`", async () => {
  const one = serverInstance(server);
  await one.call("append", "", [said, { ...said, at: 2 }]);
  // what a chat took over is dropped, the newer stays
  expect(await one.call("drop", "", [{ ...said, at: 0 }, said])).toEqual([{ ...said, at: 2 }]);
  await one.call("clear", "");
  await one.call("append", "", [said]);
  expect(one.stored()).toEqual({ own: [said] });
  expect(await one.call("events", "")).toEqual([said]);
});
