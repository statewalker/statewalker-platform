// Versions and their ranges (src/versions.ts), and the releases an install takes from repositories
// (src/resolve.ts; statewalker/statewalker-root#966).

import { describe, expect, test } from "vitest";
import {
  inRange,
  isRange,
  type ReleaseFacts,
  ResolveError,
  type ResolveInput,
  resolveReleases,
} from "../src/archive.js";

test.each<[string, string[], string[]]>([
  ["^1.4.0", ["1.4.0", "1.10.2", "1.5.0-beta.1"], ["1.3.9", "2.0.0", "2.0.0-beta.1", "1.4.0-rc.1"]],
  ["^0.4.0", ["0.4.0", "0.4.9"], ["0.5.0", "0.3.0", "1.0.0"]],
  ["^0.0.0", ["0.0.0"], ["0.0.1", "0.1.0"]],
  ["~1.4.2", ["1.4.2", "1.4.9"], ["1.5.0", "1.4.1"]],
  ["1.4.0", ["1.4.0", "1.4.0+build"], ["1.4.1"]],
  ["1.x", ["1.0.0", "1.9.0"], ["2.0.0", "0.9.0"]],
  [">=1.2.0 <1.5.0", ["1.2.0", "1.4.9"], ["1.5.0", "1.1.0"]],
  [">= 1.2", ["1.2.0", "3.0.0"], ["1.1.9"]],
  [">1.2", ["1.3.0"], ["1.2.9"]],
  ["<=1.2", ["1.2.9"], ["1.3.0"]],
  ["1.2.0 - 1.4.0", ["1.2.0", "1.4.0"], ["1.4.1"]],
  ["^1.0.0 || ^3.0.0", ["1.1.0", "3.0.1"], ["2.0.0"]],
  ["*", ["0.0.1", "9.0.0"], []],
])("%s takes its versions alone", (range, inside, outside) => {
  expect(inside.filter((v) => !inRange(v, range))).toEqual([]);
  expect(outside.filter((v) => inRange(v, range))).toEqual([]);
});

test("what is no range, or no version, fits nothing", () => {
  expect(isRange("latest")).toBe(false);
  expect(inRange("1.0.0", "latest")).toBe(false);
  expect(inRange("1.0", "*")).toBe(false);
});

type Shelf = Record<string, Record<string, Partial<ReleaseFacts>>>;
/** Requirements: `needs({ b: "^1.0.0" })`. */
const needs = (ranges: Record<string, string>): Partial<ReleaseFacts> => ({
  requires: Object.entries(ranges).map(([fragment, range]) => ({
    kind: "command" as const,
    token: `${fragment}/x`,
    fragment,
    range,
  })),
});
const full = (facts: Partial<ReleaseFacts> = {}): ReleaseFacts => ({
  platform: "^1.0.0",
  hosts: ["node", "workerd", "cloudflare", "browser"],
  ...facts,
});
/** The answer over `repositories`, each with its fragments' versions, in the user's order. */
async function resolve(
  repositories: Record<string, Shelf>,
  wanted: ResolveInput["wanted"],
  more: Partial<ResolveInput> = {},
) {
  const found = await resolveReleases({
    wanted,
    platform: "1.2.0",
    bundled: {},
    releases: async (id) =>
      Object.entries(repositories).flatMap(([repository, shelf]) =>
        Object.keys(shelf[id] ?? {}).map((version) => ({ id, version, repository })),
      ),
    facts: async ({ id, version, repository }) => full(repositories[repository]?.[id]?.[version]),
    ...more,
  });
  return found.map((r) => `${r.repository}:${r.id}@${r.version}`).sort();
}
const problemOf = (run: Promise<unknown>) =>
  run.then(
    () => undefined,
    (e) => (e as ResolveError).problem,
  );

describe("an install", () => {
  test("takes the newest version, and everything it needs, once each", async () => {
    const one = {
      a: { "1.0.0": {}, "1.10.0": needs({ b: "^1.0.0", c: "^2.0.0" }), "1.9.0": {} },
      b: { "1.0.0": {}, "1.3.0": needs({ c: "^2.0.0" }), "2.0.0": {} },
      c: { "2.0.0": {}, "2.1.0": needs({ a: "^1.0.0" }) },
    };
    expect(await resolve({ one }, [{ id: "a" }])).toEqual([
      "one:a@1.10.0",
      "one:b@1.3.0",
      "one:c@2.1.0",
    ]);
  });

  test("takes a fragment of the first repository, in the user's order, that has one that fits", async () => {
    const mine = { b: { "1.0.0": {} } };
    const theirs = { a: { "1.0.0": needs({ b: "^1.0.0" }) }, b: { "1.5.0": {}, "2.0.0": {} } };
    expect(await resolve({ mine, theirs }, [{ id: "a" }])).toEqual([
      "mine:b@1.0.0",
      "theirs:a@1.0.0",
    ]);
    expect(await resolve({ theirs, mine }, [{ id: "a" }])).toEqual([
      "theirs:a@1.0.0",
      "theirs:b@1.5.0",
    ]);
    // the first has none that fits: the next is asked
    expect(await resolve({ mine, theirs }, [{ id: "b", range: "^2.0.0" }])).toEqual([
      "theirs:b@2.0.0",
    ]);
  });

  test("goes back to an older version when the newest can't be with the others", async () => {
    const one = {
      a: { "1.0.0": needs({ c: "^1.0.0" }), "1.1.0": needs({ c: "^2.0.0" }) },
      b: { "1.0.0": needs({ c: "^1.0.0" }) },
      c: { "1.0.0": {}, "2.0.0": {} },
    };
    expect(await resolve({ one }, [{ id: "a" }, { id: "b" }])).toEqual([
      "one:a@1.0.0",
      "one:b@1.0.0",
      "one:c@1.0.0",
    ]);
  });

  test("whose ranges can't be reconciled is refused, naming who asks what", async () => {
    const one = {
      a: { "1.0.0": needs({ c: "^1.0.0" }) },
      b: { "1.0.0": needs({ c: "^2.0.0" }) },
      c: { "1.0.0": {}, "2.0.0": {} },
    };
    const run = resolve({ one }, [{ id: "a" }, { id: "b" }]);
    await expect(run).rejects.toThrow(ResolveError);
    await expect(run).rejects.toThrow('"a" requires ^1.0.0, "b" requires ^2.0.0');
    expect(await problemOf(run)).toMatchObject({ code: "conflict", id: "c" });
  });

  test("of what no repository has, or this platform does not run, is refused", async () => {
    const one = {
      a: { "1.0.0": needs({ gone: "^1.0.0" }) },
      new: { "3.0.0": { platform: "^2.0.0" } },
      page: { "1.0.0": { hosts: ["browser" as const] } },
    };
    expect(await problemOf(resolve({ one }, [{ id: "a" }]))).toEqual({
      code: "not-found",
      id: "gone",
      ranges: [{ range: "^1.0.0", by: "a" }],
      versions: [],
    });
    expect(await problemOf(resolve({ one }, [{ id: "new" }]))).toMatchObject({ code: "platform" });
    const onNode = { host: "node" as const };
    expect(await problemOf(resolve({ one }, [{ id: "page" }], onNode))).toMatchObject({
      code: "platform",
    });
  });

  test("offers a pre-release only to who asks for them", async () => {
    const one = { a: { "1.0.0": {}, "1.1.0-beta.1": {} } };
    expect(await resolve({ one }, [{ id: "a" }])).toEqual(["one:a@1.0.0"]);
    expect(await resolve({ one }, [{ id: "a" }], { prereleases: true })).toEqual([
      "one:a@1.1.0-beta.1",
    ]);
  });

  test("uses the application's own fragments, at their versions", async () => {
    const one = { a: { "1.0.0": needs({ files: "^1.0.0" }) }, files: { "1.9.0": {} } };
    expect(await resolve({ one }, [{ id: "a" }], { bundled: { files: "1.1.0" } })).toEqual([
      "one:a@1.0.0",
    ]);
    expect(
      await problemOf(resolve({ one }, [{ id: "a" }], { bundled: { files: "2.0.0" } })),
    ).toMatchObject({ code: "conflict", id: "files", versions: ["2.0.0"] });
  });
});

describe("with fragments installed", () => {
  const one = {
    a: { "1.0.0": {}, "1.1.0": {} },
    b: { "1.0.0": needs({ a: "^1.0.0" }), "2.0.0": needs({ a: "^1.1.0" }) },
  };
  const other = { a: { "1.7.0": {} } };
  const at = (id: string, version: string, repository = "one") => ({
    id,
    version,
    repository,
    facts: full((one as Shelf)[id]?.[version]),
  });

  test("those that still fit stay as they are", async () => {
    const installed = [at("a", "1.0.0")];
    expect(await resolve({ one }, [{ id: "b", range: "^1.0.0" }], { installed })).toEqual([
      "one:b@1.0.0",
    ]);
  });

  test("one moves when a new one needs it, and only within its own repository", async () => {
    const installed = [at("a", "1.0.0")];
    expect(await resolve({ other, one }, [{ id: "b" }], { installed })).toEqual([
      "one:a@1.1.0",
      "one:b@2.0.0",
    ]);
  });

  test("one asked for moves to its newest; nothing is left to do when it is there", async () => {
    expect(await resolve({ one }, [{ id: "a" }], { installed: [at("a", "1.0.0")] })).toEqual([
      "one:a@1.1.0",
    ]);
    expect(await resolve({ one }, [{ id: "a" }], { installed: [at("a", "1.1.0")] })).toEqual([]);
    // its repository no longer has it: it stays
    expect(await resolve({}, [{ id: "a" }], { installed: [at("a", "1.0.0")] })).toEqual([]);
  });

  test("an update another one does not allow is not offered", async () => {
    const shelf = { a: { "1.0.0": {}, "2.0.0": {} }, b: { "1.0.0": needs({ a: "^1.0.0" }) } };
    const installed = [at("a", "1.0.0"), at("b", "1.0.0")];
    expect(await resolve({ one: shelf }, [{ id: "a" }], { installed })).toEqual([]);
    expect(
      await problemOf(resolve({ one: shelf }, [{ id: "a", range: "^2.0.0" }], { installed })),
    ).toMatchObject({ code: "conflict", id: "a" });
  });
});
