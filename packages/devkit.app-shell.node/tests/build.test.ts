// What the app shell builds with, on its own: a fragment's assets copied only as it declares them,
// the page's inputs (client halves and the entries they declare), and Durable Object storages kept
// in files across a restart of the process.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, test } from "vitest";
import { binOf, copyAssets, webInputs } from "../src/index.js";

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

test("a binary is the application's own, else the nearest folder's above it", () => {
  const top = mkdtempSync(`${tmpdir()}/bins-`);
  const app = `${top}/pkg/tests/app/`;
  mkdirSync(`${top}/pkg/node_modules/.bin`, { recursive: true });
  mkdirSync(app, { recursive: true });
  writeFileSync(`${top}/pkg/node_modules/.bin/tool`, "");
  expect(binOf(app, "tool")).toBe(`${top}/pkg/node_modules/.bin/tool`);
  mkdirSync(`${app}node_modules/.bin`, { recursive: true });
  writeFileSync(`${app}node_modules/.bin/tool`, "");
  expect(binOf(app, "tool")).toBe(`${app}node_modules/.bin/tool`);
  // nowhere: where the application's own would be, for the error to name
  expect(binOf(app, "missing-tool")).toBe(`${app}node_modules/.bin/missing-tool`);
});
