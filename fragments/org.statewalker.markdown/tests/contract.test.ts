// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and the client half and assets it declares are files of the package.

import { existsSync, readFileSync } from "node:fs";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const fragment = await fragmentPackage(new URL("..", import.meta.url));

const src = new URL("../src/", import.meta.url);

test("the fragment is org.statewalker.markdown, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.markdown");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => v.id);
  for (const key of keys) expect(String(key).startsWith(`${api.ID}/`), String(key)).toBe(true);
});

test("its client half and assets are in the package", () => {
  if (fragment.client)
    expect(existsSync(new URL(fragment.client.source, src)), fragment.client.source).toBe(true);
  for (const asset of fragment.assets ?? [])
    expect(existsSync(new URL(`assets/${asset}`, src)), asset).toBe(true);
});

test("its client half is the package's ./client entry", async () => {
  const pkg = JSON.parse(
    await import("node:fs").then((fs) =>
      fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ),
  ) as { exports: Record<string, { source: string }> };
  expect(pkg.exports["./client"]?.source).toBe(`./src/${fragment.client?.source}`);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1010)", () => {
  expect(contractProblems(api)).toEqual([]);
});

// The amended declaration API (statewalker/statewalker-root#1021): the runtime half carries no
// version (its package's, paired by the host) and no server part, and declares its contributions
// as data; its tokens, built by `declare(ID)` and the kernel's schemas, equal those of the API
// before (tests/fixtures/api-before.json).
test("the runtime half stands alone: no version, no server part, its contributions as data", () => {
  expect(runtimeHalf.version).toBeUndefined();
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
});

test("its tokens equal those of the API before declare(ID)", () => {
  const before = JSON.parse(
    readFileSync(new URL("./fixtures/api-before.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>;
  for (const [name, value] of Object.entries(before))
    expect(
      JSON.parse(JSON.stringify((api as Record<string, unknown>)[name] ?? null)),
      name,
    ).toEqual(value);
});
