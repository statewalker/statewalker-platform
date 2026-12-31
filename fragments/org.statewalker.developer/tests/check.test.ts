// One command says all that is wrong with a project (statewalker/statewalker-root#1174), and what it
// could not check.

import type { TestReport } from "@statewalker/fragment.build-tests/api";
import { expect, test } from "vitest";
import { Check, MAX_LISTED, MAX_SHOWN } from "../src/api.js";
import { SITE, start } from "./app.js";

const failing: TestReport = {
  files: [
    {
      project: SITE,
      uri: `${SITE}/tests/sum.test.ts`,
      path: "tests/sum.test.ts",
      state: "fail",
      ms: 2,
      at: 0,
      logs: [],
      tests: [
        { name: "adds", state: "pass", ms: 1 },
        {
          name: "subtracts",
          state: "fail",
          ms: 1,
          failures: [{ message: "expected 1 to be 2", path: "src/sum.ts", line: 4 }],
        },
      ],
    },
  ],
  passed: 1,
  failed: 1,
  skipped: 0,
  running: false,
};

test("a project that works: its page and its tests, nothing wrong", async () => {
  const { says, write, asked } = await start();
  await write("a.txt", "fine\n");
  says.tests = {
    ...failing,
    files: failing.files.map((f) => ({ ...f, tests: [] })),
    passed: 2,
    failed: 0,
  };
  expect(await asked(Check, { project: "site" })).toEqual({
    project: SITE,
    ok: true,
    errors: [],
    warnings: [],
    more: 0,
    tests: { passed: 2, failed: 0 },
    page: { path: "/", text: "Hello", console: [] },
    unchecked: [],
  });
});

test("a code that does not build: where, and the page is not read", async () => {
  const { says, write, asked } = await start();
  await write("a.txt", "fine\nan ERROR\na WARN\n");
  const found = await asked(Check);
  expect(found).toMatchObject({
    ok: false,
    errors: [{ from: "Texts", message: "an ERROR", uri: `${SITE}/a.txt`, line: 2 }],
    warnings: [{ from: "Texts", message: "a WARN", uri: `${SITE}/a.txt`, line: 3 }],
  });
  expect(found.page).toBeUndefined();
  expect(found.unchecked).toContain("The page: it shows once the build works");
  expect(says.asked).toEqual([]);
});

test("a test that fails, and an error of the page, each at its line", async () => {
  const { says, write, asked } = await start();
  await write("a.txt", "fine\n");
  says.tests = failing;
  const uri = `${SITE}/index.md`;
  says.page = () => ({
    path: "/",
    title: "Site",
    text: "x".repeat(MAX_SHOWN + 10),
    errors: 1,
    busy: true,
    console: [
      { level: "log", text: "loaded" },
      { level: "error", text: "days is not defined", uri, line: 7 },
    ],
  });
  const found = await asked(Check, { uri });
  expect(says.asked).toEqual([{ project: SITE, uri }]);
  expect(found).toMatchObject({
    ok: false,
    errors: [
      {
        from: "Tests",
        message: "subtracts\nexpected 1 to be 2",
        uri: `${SITE}/src/sum.ts`,
        line: 4,
      },
      { from: "Page", message: "days is not defined", uri, line: 7 },
    ],
    tests: { passed: 1, failed: 1 },
    unchecked: ["The page still changed when it was read: look at it again"],
  });
  expect(found.page.text).toHaveLength(MAX_SHOWN);
  expect(found.page.console).toEqual(["loaded"]);
});

test("what could not be checked is said, never taken for a success", async () => {
  const none = await start({ builds: false, tested: false, shown: false });
  expect((await none.asked(Check)).unchecked).toEqual([
    "Nothing builds this project: no builder is of its kind",
  ]);
  const { says, write, asked } = await start();
  await write("a.txt", "fine\n");
  says.page = () => {
    throw new Error("no page is open");
  };
  const found = await asked(Check);
  expect(found.ok).toBe(true);
  expect(found.unchecked).toEqual([
    "The project has no tests",
    expect.stringMatching(/^The page: /),
  ]);
});

test("a long list is cut, and how much is left out is said", async () => {
  const { write, asked } = await start();
  await write("a.txt", "an ERROR\n".repeat(MAX_LISTED + 5));
  await write("b.txt", "a WARN\n");
  const found = await asked(Check);
  expect(found.errors).toHaveLength(MAX_LISTED);
  expect(found.warnings).toEqual([]);
  expect(found.more).toBe(6);
});

test("a project that is not there, or hidden from agents, is no project", async () => {
  const { app, asked, run } = await start();
  await expect(run(Check, { project: "none" })).rejects.toMatchObject({ code: "not-found" });
  await app.call("setRules", [{ path: SITE, mode: "hidden", agent: true }]);
  await expect(asked(Check, { project: "site" })).rejects.toMatchObject({ code: "not-found" });
});
