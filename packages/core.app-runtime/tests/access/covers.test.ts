// `covers` (statewalker/statewalker-root#859): whether whoever may read something under an
// output folder may read a source a build copies there, for every subject, over the owner's rules
// and the fragments' defaults.

import { expect, test } from "vitest";
import { covers, type PathRule } from "../../src/access/paths.js";

const OUT = "resource://w/web/build";

test("no rule, or one naming both: covered", () => {
  expect(covers([], [], "resource://w/web/a.ts", OUT)).toBe(true);
  const project: PathRule[] = [{ path: "resource://w/web", mode: "hidden", user: "carol" }];
  expect(covers(project, [], "resource://w/web/a.ts", OUT)).toBe(true);
});

test("a source hidden from someone the output folder is not: not covered", () => {
  const rules: PathRule[] = [{ path: "resource://w/web/private", mode: "hidden", user: "bob" }];
  expect(covers(rules, [], "resource://w/web/private/salary.txt", OUT)).toBe(false);
  expect(covers(rules, [], "resource://w/web/a.ts", OUT)).toBe(true);
  // for agents too, and a default (a fragment's) as well
  const agents: PathRule[] = [{ path: "resource://w/web/keys", mode: "hidden", agent: true }];
  expect(covers(agents, [], "resource://w/web/keys/k", OUT)).toBe(false);
  expect(
    covers([], [{ path: "resource://**/*.key", mode: "hidden" }], "resource://w/web/a.key", OUT),
  ).toBe(false);
});

test("a rule under the output folder: hiding narrows it (covered), anything else may lift (not)", () => {
  const hides: PathRule[] = [{ path: `${OUT}/secret`, mode: "hidden", user: "bob" }];
  expect(covers(hides, [], "resource://w/web/a.ts", OUT)).toBe(true);
  const project: PathRule[] = [
    { path: "resource://w/web", mode: "hidden", user: "bob" },
    { path: `${OUT}/public`, mode: "read", user: "bob" },
  ];
  expect(covers(project, [], "resource://w/web/a.ts", OUT)).toBe(false);
  // a read-only rule on the source alone still lets its readers read it: covered
  expect(
    covers(
      [{ path: "resource://w/web/a.ts", mode: "read", user: "bob" }],
      [],
      "resource://w/web/a.ts",
      OUT,
    ),
  ).toBe(true);
});
