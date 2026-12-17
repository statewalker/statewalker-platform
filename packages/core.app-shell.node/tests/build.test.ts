// What the app shell builds with, on its own: a fragment's assets copied only as it declares them,
// and Durable Object storages kept in files across a restart of the process.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, test } from "vitest";
import { copyAssets, fileDoStorages } from "../src/index.js";

const fragment = (assets?: string[]) => ({ id: "org.example.f", assets }) as never;

test("a fragment's declared assets are copied; a missing or undeclared one fails the build", () => {
  const from = mkdtempSync(`${tmpdir()}/assets-`);
  writeFileSync(`${from}/a.svg`, "<svg/>");
  const to = `${mkdtempSync(`${tmpdir()}/out-`)}/f`;
  copyAssets(from, fragment(["a.svg"]), to);
  expect(readFileSync(`${to}/a.svg`, "utf8")).toBe("<svg/>");
  expect(() => copyAssets(from, fragment(["a.svg", "b.svg"]), to)).toThrow(/missing b\.svg/);
  expect(() => copyAssets(from, fragment([]), to)).toThrow(/not declared a\.svg/);
  const none = `${mkdtempSync(`${tmpdir()}/out-`)}/f`;
  copyAssets(`${from}/nowhere`, fragment(), none);
  expect(existsSync(none)).toBe(false);
});

test("a Durable Object's storage in a file keeps its rows when opened again", () => {
  const dir = mkdtempSync(`${tmpdir()}/do-`);
  mkdirSync(dir, { recursive: true });
  const first = fileDoStorages(dir)("runtime:alice/files");
  first.sql.exec("CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT)");
  first.sql.exec("INSERT INTO kv VALUES (?, ?)", "a", "1");
  const again = fileDoStorages(dir)("runtime:alice/files");
  expect(again.sql.exec("SELECT v FROM kv WHERE k = ?", "a").toArray()).toEqual([{ v: "1" }]);
});
