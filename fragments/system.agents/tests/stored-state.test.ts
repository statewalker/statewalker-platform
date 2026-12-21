// Its stored state (statewalker/statewalker-root#1027): data an instance stored before `state`,
// plain JSON under the same keys, reads unchanged; a value of another shape is refused.

import { serverInstance } from "@statewalker/core.app-runtime/testing";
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
