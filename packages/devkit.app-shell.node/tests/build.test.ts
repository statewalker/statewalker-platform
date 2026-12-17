// What the app shell builds with, on its own: a fragment's assets copied only as it declares them,
// the page's inputs (client halves and the entries they declare), and Durable Object storages kept
// in files across a restart of the process.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, test } from "vitest";
import { copyAssets, fileDoStorages, webInputs } from "../src/index.js";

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

test("a multi-locale sidecar's assets are copied from their locale's folder", () => {
  const from = mkdtempSync(`${tmpdir()}/assets-`);
  mkdirSync(`${from}/de`);
  writeFileSync(`${from}/de/a.svg`, "<svg de/>");
  const to = `${mkdtempSync(`${tmpdir()}/out-`)}/f`;
  copyAssets(from, fragment(["de/a.svg"]), to);
  expect(readFileSync(`${to}/de/a.svg`, "utf8")).toBe("<svg de/>");
  expect(() => copyAssets(from, fragment([]), to)).toThrow(/not declared de\/a\.svg/);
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

test("the page's inputs: each client half, and the entries it declares beside it", () => {
  const half = (id: string, client?: object) => ({
    folder: `/f/${id}/src`,
    fragment: { id, client } as never,
  });
  expect(
    webInputs("/app/", [
      half("org.example.plain"),
      half("org.example.view", { source: "../client/client.tsx", components: [] }),
      half("org.example.frame", {
        source: "../client/client.tsx",
        components: [],
        entries: { runtime: "../client/runtime.ts" },
      }),
    ]),
  ).toEqual({
    app: "/app/web/main.tsx",
    "fragments/org.example.view": "/f/org.example.view/src/../client/client.tsx",
    "fragments/org.example.frame": "/f/org.example.frame/src/../client/client.tsx",
    "fragments/org.example.frame/runtime": "/f/org.example.frame/src/../client/runtime.ts",
  });
  expect(() =>
    webInputs("/app/", [
      half("org.example.bad", { source: "c.tsx", components: [], entries: { "../x": "x.ts" } }),
    ]),
  ).toThrow(/not a lowercase name/);
});
