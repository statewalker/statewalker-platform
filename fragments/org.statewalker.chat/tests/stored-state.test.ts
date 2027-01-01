// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.host/testing";
import { expect, test, vi } from "vitest";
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
});

test("what was removed is kept for a day, the newest twenty; then it is gone", async () => {
  vi.useFakeTimers({ now: 1_000_000 });
  const day = 24 * 60 * 60 * 1000;
  const one = serverInstance(server);
  for (let n = 1; n <= 22; n++) await one.call("create", "alice", `Chat ${n}`, n);
  const kept = () => Object.keys(one.stored()).filter((key) => key.startsWith("events/")).length;
  for (let n = 1; n <= 21; n++) await one.call("remove", "alice", `s${n}`);
  expect(kept()).toBe(21);
  expect(await one.call("restore", "alice", "s1")).toBeNull();
  expect(one.alarm()).toBe(1_000_000 + day);
  vi.advanceTimersByTime(day);
  expect(await one.call("restore", "alice", "s2")).toMatchObject({ id: "s2" });
  await one.call("alarm");
  expect(await one.call("restore", "alice", "s3")).toBeNull();
  expect(await one.call("list", "alice")).toMatchObject([{ id: "s22" }, { id: "s2" }]);
  expect(Object.keys(one.stored()).sort()).toEqual([
    "events/alice/s2",
    "events/alice/s22",
    "next",
    "sessions/alice",
  ]);
  vi.useRealTimers();
});
