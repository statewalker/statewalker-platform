// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.host/testing";
import { expect, test } from "vitest";
import { server } from "../src/server.js";

test("reads the sessions and threads stored in the format before state", async () => {
  const one = serverInstance(server, {
    "session/alice": "s-1",
    [`thread/${encodeURIComponent("bob@x")}/${encodeURIComponent("chat/1")}`]: "s-2",
  });
  expect(await one.call("session", "alice")).toBe("s-1");
  expect(await one.call("session", "bob@x", "chat/1")).toBe("s-2");
  await one.call("setSession", "alice", undefined);
  await one.call("setSession", "carol", "s-3", "t");
  expect(one.stored()).toEqual({ "thread/bob%40x/chat%2F1": "s-2", "thread/carol/t": "s-3" });
});

test("finds the conversation of a session, one held to chosen files as well", async () => {
  const one = serverInstance(server, {});
  await one.call("setSession", "alice", "s-1");
  await one.call("setSession", "alice", "s-2", "chat/1");
  await one.call(
    "setSession",
    "alice",
    JSON.stringify({ own: "x", session: "s-3" }),
    "held:chat/2",
  );
  await one.call("setSession", "alice", JSON.stringify({ own: "y", session: "s-4" }), "held:");
  const of = (session: string, user = "alice") => one.call("threadOf", user, session);
  expect(await Promise.all(["s-1", "s-2", "s-3", "s-4"].map((id) => of(id)))).toEqual([
    "",
    "chat/1",
    "chat/2",
    "",
  ]);
  expect(await of("s-9")).toBeUndefined();
  expect(await of("s-2", "bob")).toBeUndefined();
});
