// `covers` (statewalker/statewalker-root#859): whether whoever may read something under an
// output folder may read a source a build copies there, for every subject, over the owner's rules
// and the fragments' defaults.

import { expect, test } from "vitest";
import { covers, hidesWithin, type PathRule, pathAccess } from "../../src/access/paths.js";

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

test("hidesWithin: a file hidden from someone who sees its folder, whatever else is restricted", () => {
  const folder = "resource://w/web";
  const readOnly: PathRule[] = [{ path: "resource://w/web/docs", mode: "read" }];
  expect(hidesWithin(readOnly, [], "resource://w/web/a.ts", folder)).toBe(false);
  const hides: PathRule[] = [{ path: "resource://w/web/private", mode: "hidden", user: "bob" }];
  expect(hidesWithin(hides, [], "resource://w/web/private/a.txt", folder)).toBe(true);
  expect(hidesWithin(hides, [], "resource://w/web/a.ts", folder)).toBe(false);
  // who does not see the folder is shown nothing of it
  const all: PathRule[] = [{ path: "resource://w", mode: "hidden", user: "bob" }];
  expect(hidesWithin([], all, "resource://w/web/a.ts", folder)).toBe(false);
});

test("hidesWithin: a folder elsewhere that another rule hides from the same people", () => {
  const [from, to] = ["resource://w/web", "resource://deployed/web"];
  const hides = (...rules: PathRule[]) => hidesWithin(rules, [], `${from}/a.ts`, to);
  const bob: PathRule = { path: from, mode: "hidden", user: "bob" };
  const there: PathRule = { path: to, mode: "hidden" };
  expect(hides(bob)).toBe(true);
  expect(hides(bob, { ...there, user: "bob" })).toBe(false);
  expect(hides(bob, there)).toBe(false);
  // from somebody else, from fewer of them, or lifted by a closer rule
  expect(hides(bob, { ...there, user: "carol" })).toBe(true);
  expect(hides(bob, { ...there, user: "bob", agent: true })).toBe(true);
  expect(hides({ ...bob, user: undefined }, { ...there, user: "bob" })).toBe(true);
  expect(
    hides(
      bob,
      { path: "resource://deployed", mode: "hidden", user: "bob" },
      { path: to, mode: "read", user: "bob" },
    ),
  ).toBe(true);
});

test("hidesWithin: what shows some of a folder elsewhere again, and a folder's own files", () => {
  const [from, to, user] = ["resource://w/web", "resource://deployed/web", "bob"];
  const hides = (...rules: PathRule[]) => hidesWithin(rules, [], `${from}/a.ts`, to);
  const all: PathRule = { path: "resource://*", mode: "hidden", user };
  expect(hides(all)).toBe(false);
  expect(hides(all, { path: "resource://deployed", mode: "read", user })).toBe(true);
  // shown again there and here: a rule by the user's name still hides it here from who has a key
  const again: PathRule = { path: "resource://*/web", mode: "read" };
  const byName: PathRule = { path: "resource://w", mode: "hidden", user };
  const everybody: PathRule = { path: "resource://*", mode: "hidden" };
  expect(hides(everybody, again, byName)).toBe(true);
  expect(hidesWithin([everybody, again], [byName], `${from}/a.ts`, to)).toBe(true);
  const both: PathRule[] = [
    { path: from, mode: "hidden", user },
    { path: to, mode: "hidden", user },
  ];
  expect(hides(...both)).toBe(false);
  expect(hides(...both, { path: `${to}/data`, mode: "read", user })).toBe(true);
  // in its own folder: a file hidden in what is shown again of a hidden project
  const own: PathRule[] = [
    { path: from, mode: "hidden", user },
    { path: `${from}/public`, mode: "read", user },
    { path: `${from}/public/secret`, mode: "hidden", user },
  ];
  expect(hidesWithin(own, [], `${from}/public/secret/a`, from)).toBe(true);
  expect(hidesWithin(own, [], `${from}/public/b`, from)).toBe(false);
});

test("hidesWithin: nobody reads a copy elsewhere of what is hidden from them, whatever the rules", () => {
  let seed = 7;
  const one = <T>(of: readonly T[]): T => {
    seed = (seed * 48271) % 2147483647;
    return of[seed % of.length] as T;
  };
  const paths = [
    ...["resource://*", "resource://**", "resource://w", "resource://w/web", "resource://*/web"],
    ...["resource://w/web/data", "resource://deployed", "resource://deployed/*"],
    ...["resource://deployed/web", "resource://deployed/web/data", "resource://**/data"],
  ];
  const people = [
    { user: "bob", level: "read" as const },
    { user: "carol", level: "write" as const },
    // signed in with a key: a rule by their name only narrows
    { user: "bob", teams: ["key:b"], level: "read" as const },
  ];
  const rule = (): PathRule => {
    const [who, agent] = [
      one(["bob", "carol", "key:b", undefined, undefined]),
      one([true, false, false]),
    ];
    return {
      path: one(paths),
      mode: one(["hidden", "hidden", "read", "write"] as const),
      ...(who && { user: who }),
      ...(!who && one([true, false]) && { role: one(["viewer", "editor"] as const) }),
      ...(agent && { agent }),
    };
  };
  const [from, to] = ["resource://w/web", "resource://deployed/web"];
  let copied = 0;
  for (let n = 0; n < 5000; n++) {
    const rules = Array.from({ length: one([1, 2, 3, 4]) }, rule);
    const defaults = Array.from({ length: one([0, 0, 1]) }, rule);
    // as a release is made: the whole project, then each of its files
    if (hidesWithin(rules, defaults, from, to)) continue;
    for (const file of ["a.ts", "data/b.csv"]) {
      if (hidesWithin(rules, defaults, `${from}/${file}`, to)) continue;
      copied++;
      for (const who of people)
        for (const agent of [undefined, "assistant"]) {
          const access = pathAccess(rules, { ...who, ...(agent && { agent }) }, defaults);
          if (access(`${from}/${file}`) === "hidden")
            expect(
              access(`${to}/${file}`),
              JSON.stringify([rules, defaults, who, agent, file]),
            ).toBe("hidden");
        }
    }
  }
  expect(copied).toBeGreaterThan(1000);
});
