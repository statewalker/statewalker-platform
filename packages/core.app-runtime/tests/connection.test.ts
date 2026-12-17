// A connection's address under the edge, parsed once for the edge and every host
// (statewalker/statewalker-root#836, step 10).
import { expect, test } from "vitest";
import { connectionOf } from "../src/index.js";

test("/ws/<kind>/<runtime> names a connection; anything else none", () => {
  expect(connectionOf("/ws/runtime/alice%2Ffiles")).toEqual({
    kind: "runtime",
    name: "alice/files",
  });
  expect(connectionOf("/ws/events/alice%2Ffiles")).toEqual({ kind: "events", name: "alice/files" });
  expect(connectionOf("/ws/storage/a")).toEqual({ kind: "storage", name: "a" });
  expect(connectionOf("/ws/other/a")).toBeUndefined();
  expect(connectionOf("/ws/runtime/")).toBeUndefined();
  expect(connectionOf("/api/runtime/describe")).toBeUndefined();
});
