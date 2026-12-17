// A connection's address under the edge, parsed once for the edge and every host
// (statewalker/statewalker-root#836, step 10), and a runtime's one prefix,
// /runtimes/<user>/<name>/ (statewalker/statewalker-root#834).
import { expect, test } from "vitest";
import {
  apiPath,
  connectionOf,
  connectionPath,
  contentPath,
  runtimePrefix,
  runtimeRoute,
} from "../src/index.js";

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

test("a runtime's prefix is /runtimes/<user>/<name>; its connections are ws/<kind> under it", () => {
  expect(runtimePrefix("alice/files")).toBe("/runtimes/alice/files");
  expect(runtimePrefix("alice/my files")).toBe("/runtimes/alice/my%20files");
  expect(runtimeRoute("/runtimes/alice/files/api/run")).toEqual({
    name: "alice/files",
    rest: ["api", "run"],
  });
  expect(runtimeRoute("/runtimes/alice/my%20files")).toEqual({ name: "alice/my files", rest: [] });
  expect(runtimeRoute("/runtimes/alice")).toBeUndefined();
  expect(runtimeRoute("/api/runtime/run")).toBeUndefined();

  expect(connectionPath("events", "alice/files")).toBe("/runtimes/alice/files/ws/events");
  expect(connectionOf("/runtimes/alice/files/ws/runtime")).toEqual({
    kind: "runtime",
    name: "alice/files",
  });
  expect(connectionOf("/runtimes/alice/files/ws/storage")).toEqual({
    kind: "storage",
    name: "alice/files",
  });
  expect(connectionOf("/runtimes/alice/files/ws/other")).toBeUndefined();
  expect(connectionOf("/runtimes/alice/files/api/run")).toBeUndefined();
});

test("the page's paths: a public method and the content route under the runtime's prefix", () => {
  expect(apiPath("runtime", "run", "alice/files")).toBe("/runtimes/alice/files/api/run");
  expect(apiPath("runtime", "dump", "alice/files")).toBe("/debug/runtime/dump");
  expect(apiPath("profile", "dump", "alice")).toBe("/debug/profile/dump");
  expect(contentPath("alice/files", "resource://notes/a b.md")).toBe(
    "/runtimes/alice/files/content?uri=resource%3A%2F%2Fnotes%2Fa%20b.md",
  );
});
