// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and its default rules hide `.git` and the checkpoints from agents only.

import { contractProblems } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.git, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.git");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => v.id);
  expect(keys.length).toBeGreaterThan(0);
  for (const key of keys) expect(String(key).startsWith(`${api.ID}/`), String(key)).toBe(true);
});

test("its default rules hide .git and the checkpoints from agents, and only from them", () => {
  expect(fragment.rules).toEqual([
    { path: "resource://**/.git", mode: "hidden", agent: true },
    { path: `resource://**/${api.CHECKPOINTS}`, mode: "hidden", agent: true },
  ]);
});

test("./repo opens a project's repository for other fragments (file-sync, statewalker-root#861)", async () => {
  const pkg = (await import("../package.json", { with: { type: "json" } })).default as {
    exports: Record<string, { source: string }>;
  };
  expect(pkg.exports["./repo"]?.source).toBe("./src/repo.ts");
  const repo = await import("../src/repo.js");
  for (const name of ["projectOf", "accessOf", "serial", "openRepository", "withRepo"])
    expect(typeof (repo as Record<string, unknown>)[name], name).toBe("function");
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1009)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("its menu item is the Show command's own: Git, in the view menu", () => {
  const show = fragment
    .contributes?.({} as never)
    .find((c) => c.kind === "command" && c.id === api.ShowHistory.id);
  expect(show).toMatchObject({
    title: "Git",
    menus: [{ menu: "view", group: "5", icon: "git-branch", title: "Git" }],
  });
});
