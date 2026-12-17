// The files fragment's contract as a package: its id is its api's ID, every key it names is under
// that id, and the client half and assets it declares are files of the package.

import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import files from "../src/index.js";

const src = new URL("../src/", import.meta.url);

test("the fragment is system.files, its api's ID", () => {
  expect(api.ID).toBe("system.files");
  expect(files.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => v.id)
    .filter((k): k is string => typeof k === "string");
  expect(keys.length).toBeGreaterThan(5);
  for (const key of keys) expect(key.startsWith(`${api.ID}/`), key).toBe(true);
});

test("its client half and assets are in the package", () => {
  expect(files.client).toBeDefined();
  expect(existsSync(new URL(files.client?.source ?? "", src)), files.client?.source).toBe(true);
  for (const asset of files.assets ?? [])
    expect(existsSync(new URL(`assets/${asset}`, src)), asset).toBe(true);
});
