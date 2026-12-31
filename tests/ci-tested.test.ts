// When CI does not test (scripts/ci-tested.mjs), and that nothing is published without a passed run.

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { decide, type PassedRun } from "../scripts/ci-tested.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const repository = "statewalker/statewalker-platform";
const passed: PassedRun = {
  path: ".github/workflows/ci.yml",
  event: "pull_request",
  headRepository: repository,
  url: "https://github.com/run/1",
};
const push = (runs: PassedRun[]) =>
  decide({ name: "push", repository, tree: "abc" }, async (tree) => (tree === "abc" ? runs : []));
const pull = (headRef: string, author: string) =>
  decide({ name: "pull_request", repository, tree: "abc", headRef, author }, async () => [passed]);

test("main is not tested again on the files a pull request passed on", async () => {
  expect(await push([passed])).toMatchObject({ test: false });
  expect(await push([{ ...passed, event: "workflow_dispatch" }])).toMatchObject({ test: false });
});

test("main is tested when no run counts for its files", async () => {
  expect(await push([])).toMatchObject({ test: true });
  expect(await push([{ ...passed, headRepository: "fork/platform" }])).toMatchObject({
    test: true,
  });
  expect(await push([{ ...passed, headRepository: undefined }])).toMatchObject({ test: true });
  expect(await push([{ ...passed, path: ".github/workflows/x.yml" }])).toMatchObject({
    test: true,
  });
  expect(await push([{ ...passed, event: "push" }])).toMatchObject({ test: true });
});

test("main is tested when GitHub does not answer", async () => {
  const failing = async () => Promise.reject(new Error("502"));
  expect(await decide({ name: "push", repository, tree: "abc" }, failing)).toMatchObject({
    test: true,
  });
});

test("a pull request is tested, the version one and Dependabot's by hand", async () => {
  expect(await pull("claude/work", "mkotelnikov")).toMatchObject({ test: true });
  expect(await pull("deps/statewalker-lockfile", "app[bot]")).toMatchObject({ test: true });
  expect(await pull("changeset-release/main", "app[bot]")).toMatchObject({ test: false });
  expect(await pull("dependabot/npm_and_yarn/ws", "dependabot[bot]")).toMatchObject({
    test: false,
  });
  const byHand = { name: "workflow_dispatch", repository, tree: "abc" };
  expect(await decide(byHand, async () => [passed])).toMatchObject({ test: true });
});

test("the release jobs run only after a passed run, on main", () => {
  const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
  const job = (name: string) =>
    ci.split(new RegExp(`^  ${name}:\\n`, "m"))[1]?.split(/^ {2}\w+:\n/m)[0] ?? "";
  const checks = ["ci", "unit", "hosts", "packed"];
  for (const name of ["tested", "version"]) {
    expect(job(name)).toContain(`needs: [plan, ${checks.join(", ")}]`);
    for (const check of checks) expect(job(name)).toContain(`needs.${check}.result == 'success'`);
  }
  expect(job("version")).toContain("needs.plan.outputs.test == 'false'");
  expect(job("version")).toContain(
    "github.event_name == 'push' && github.ref == 'refs/heads/main'",
  );
  // a skipped job upstream would skip them too, so each names the job it follows
  for (const [name, before] of [
    ["pack", "version"],
    ["publish", "pack"],
    ["releases", "pack"],
  ])
    expect(job(name as string)).toContain(`!cancelled() && needs.${before}.result == 'success'`);
});

test("the required check, ci / ci, runs only after the packages' tests passed", () => {
  const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
  // no always() or cancelled(): a failed or skipped job before it leaves the check missing
  expect(ci).toContain(
    "  ci:\n    needs: [plan, unit]\n    if: needs.plan.outputs.test == 'true'\n    uses:",
  );
});
