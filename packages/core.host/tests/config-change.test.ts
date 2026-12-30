// A change of the fragments that waited for its code, over a configuration changed meanwhile.

import { expect, test } from "vitest";
import { changed } from "../src/config-change.js";
import type { RuntimeConfig } from "../src/index.js";

const from: RuntimeConfig = {
  formatVersion: 2,
  id: "alice/app",
  owner: "alice",
  application: { id: "app", version: "1.0.0" },
  overlay: { add: ["x"], exclude: ["b"] },
  mounts: ["notes"],
  access: { bob: "write" },
  resolved: { x: { version: "1.0.0", archive: "x1" } },
};
const to: RuntimeConfig = {
  ...from,
  overlay: { add: ["x", "b"], exclude: [] },
  consent: { b: "allow" },
  resolved: { ...from.resolved, b: { version: "1.0.0", archive: "b1" } },
};

test("alone, it is the change", () => {
  expect(changed(from, to, from)).toEqual(to);
});

test("only the fragments it names change; the rest is as it is now", () => {
  const now: RuntimeConfig = {
    ...from,
    overlay: { add: [], exclude: ["b", "y"] },
    access: { carol: "read" },
    revoked: ["t"],
    consent: { y: "block" },
    resolved: {},
  };
  expect(changed(from, to, now)).toEqual({
    ...now,
    overlay: { add: ["b"], exclude: ["y"] },
    consent: { y: "block", b: "allow" },
    resolved: { b: { version: "1.0.0", archive: "b1" } },
  });
});
