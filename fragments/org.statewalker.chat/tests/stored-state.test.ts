// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

const session = { id: "s1", title: "First", created: 1, updated: 2 };
const said = { role: "user", text: "hi", at: 1 };

test("reads the sessions and events stored in the format before state", async () => {
  const one = serverInstance(server, {
    next: 1,
    "sessions/alice": [session],
    "events/alice/s1": [said],
  });
  expect(await one.call("list", "alice")).toEqual([session]);
  expect(await one.call("events", "alice", "s1")).toEqual([said]);
  expect(await one.call("list", "bob")).toEqual([]);
  const made = (await one.call("create", "alice", "Second", 5)) as { id: string };
  expect(made.id).toBe("s2");
  expect(one.stored()).toMatchObject({ next: 2, "events/alice/s2": [] });
  await one.call("remove", "alice", "s1");
  expect(one.stored()["events/alice/s1"]).toBeUndefined();
});
