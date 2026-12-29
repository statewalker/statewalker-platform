// Mounts that show other folders' files (statewalker-platform#831): their access follows those
// folders'.

import { expect, test } from "vitest";
import {
  type Access,
  type PathRule,
  pathAccess,
  type ShownAt,
  shownAccess,
  shownSources,
} from "../../src/access/index.js";

const shown: ShownAt[] = [
  { root: "resource://doc-ab", folders: ["resource://doc"], reads: ["resource://doc/.git"] },
  { root: "resource://both", folders: ["resource://doc-ab", "resource://other"] },
  { root: "resource://ring", folders: ["resource://ring"] },
];
const rules: PathRule[] = [
  { path: "resource://doc/secret", mode: "hidden", user: "bob" },
  { path: "resource://doc/a#b", mode: "hidden", user: "bob" },
  { path: "resource://other/x", mode: "hidden", user: "bob" },
  { path: "resource://doc/.git", mode: "hidden", user: "carol" },
];
const of = (user: string, level: "write" | "admin" = "write"): ((uri: string) => Access) =>
  shownAccess(pathAccess(rules, { user, level }), shown);

test("nobody may do more than read there, not the owner either", () => {
  expect(of("alice", "admin")("resource://doc-ab/a.md")).toBe("read");
  expect(of("alice", "admin")("resource://doc-ab")).toBe("read");
  expect(of("alice", "admin")("resource://doc/a.md")).toBe("admin");
  expect(of("alice", "admin")("resource://doc-abc/a.md")).toBe("admin");
});

test("what is hidden in the folder is hidden where it is shown, in every spelling", () => {
  const bob = of("bob");
  expect(bob("resource://doc-ab/secret/key")).toBe("hidden");
  expect(bob("resource+text://doc-ab/%73ecret/key")).toBe("hidden");
  expect(bob("resource://doc-ab/docs/../secret")).toBe("hidden");
  expect(bob("resource://doc-ab/public")).toBe("read");
});

test("all is hidden from who may not see what it is read from", () => {
  expect(of("carol")("resource://doc-ab/public")).toBe("hidden");
  expect(of("carol")("resource://doc/public")).toBe("write");
});

test("of several folders, the least access counts, through a folder shown too; a ring shows nothing", () => {
  expect(of("bob")("resource://both/x")).toBe("hidden");
  expect(of("bob")("resource://both/secret")).toBe("hidden");
  expect(of("bob")("resource://both/y")).toBe("read");
  expect(of("carol")("resource://both/y")).toBe("hidden");
  expect(of("alice")("resource://ring/y")).toBe("hidden");
});

test("a rule on the mount itself still narrows", () => {
  const access = shownAccess(
    pathAccess([{ path: "resource://doc-ab/b", mode: "hidden" }], { user: "bob", level: "write" }),
    shown,
  );
  expect(access("resource://doc-ab/b")).toBe("hidden");
});

test("what a file there is read from", () => {
  expect(shownSources(shown, "resource://doc/a")).toEqual(["resource://doc/a"]);
  expect(shownSources(shown, "resource://doc-ab/a%23b")).toEqual([
    "resource://doc-ab/a%23b",
    "resource://doc/a%23b",
    "resource://doc/.git",
  ]);
});
