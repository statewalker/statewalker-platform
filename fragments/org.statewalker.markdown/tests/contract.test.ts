// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and the client half and assets it declares are files of the package.

import { existsSync } from "node:fs";
import { contractProblems } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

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
