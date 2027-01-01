// What other fragments know about files: the answers of every source merged for the caller, a
// hidden file never told of, a source that fails or never answers left out.

import { defineFragment, provide } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { afterEach, expect, test, vi } from "vitest";
import {
  BaselineOf,
  FileActions,
  FileActionsFor,
  FileBaseline,
  FileFields,
  type FileInfoSource,
  FileMarks,
  FilePreview,
  FileProgress,
  FileStatus,
  type FileStatusEntry,
  FilesInfo,
  WriteFile,
} from "../src/api.js";
import { SOURCE_TIMEOUT } from "../src/file-info.js";
import { testRuntime } from "./app.js";

const A = "resource://notes/a.md";
const B = "resource://notes/b.md";
const SECRET = "resource://notes/secret/c.md";

const status = (severity: FileStatusEntry["severity"], word: string): FileStatusEntry => ({
  severity,
  word,
  text: `It is ${word}.`,
});
const says = <T>(of: Record<string, T>): FileInfoSource<T> => ({ read: async () => of });

/** What each source was asked about. */
const asked: string[][] = [];

const first = defineFragment({
  id: "test.first",
  contributes: [
    provide(FileStatus, {
      level: "workspace",
      create: () => ({
        read: async (uris) => {
          asked.push([...uris]);
          return { [A]: [status("changed", "Changed")], [SECRET]: [status("error", "Leaked")] };
        },
      }),
    }),
    provide(FileProgress, {
      level: "workspace",
      create: () => says({ [A]: { label: "Building", done: 1, total: 4 } }),
    }),
    provide(FileActions, {
      level: "workspace",
      create: () => ({
        offer: async (uris) =>
          uris.length === 1
            ? [{ title: "One", group: "open", command: "test.first/one", args: { uri: A } }]
            : [],
      }),
    }),
  ],
});
const second = defineFragment({
  id: "test.second",
  contributes: [
    provide(FileStatus, {
      level: "workspace",
      create: () => says({ [A]: [status("ok", "Saved"), status("conflict", "Conflict")] }),
    }),
    provide(FileFields, {
      level: "workspace",
      create: () => says({ [B]: [{ id: "owner", title: "Owner", value: "Ann", column: true }] }),
    }),
    provide(FilePreview, {
      level: "workspace",
      create: () => says({ [B]: { uri: B, mime: "image/png" } }),
    }),
    provide(FileActions, {
      level: "workspace",
      create: () => ({
        offer: async () => [{ title: "Any", group: "about", command: "test.second/any" }],
      }),
    }),
  ],
});
const broken = defineFragment({
  id: "test.broken",
  contributes: [
    provide(FileStatus, {
      level: "workspace",
      create: () => ({ read: () => Promise.reject(new Error("no")) }),
    }),
    provide(FileFields, {
      level: "workspace",
      create: () => {
        throw new Error("not made");
      },
    }),
  ],
});

afterEach(() => {
  vi.restoreAllMocks();
  asked.length = 0;
});

async function runtime(fragments = [first, second]) {
  const app = await testRuntime({ fragments });
  for (const uri of [A, B, SECRET]) await app.run(WriteFile, { uri, text: "x" });
  return app;
}

test("every source's answers are merged, the heaviest status first", async () => {
  const { h, run } = await runtime();
  const uris = [A, B, "resource://notes/none.md"];
  expect(await run(FilesInfo, { uris, detailed: true })).toEqual({
    files: [
      {
        uri: A,
        progress: { label: "Building", done: 1, total: 4 },
        statuses: [
          status("conflict", "Conflict"),
          status("changed", "Changed"),
          status("ok", "Saved"),
        ],
        fields: [],
      },
      {
        uri: B,
        statuses: [],
        fields: [{ id: "owner", title: "Owner", value: "Ann", column: true }],
        preview: { uri: B, mime: "image/png" },
      },
    ],
  });
  h.sleep();
});

test("a preview is told only in detail", async () => {
  const { h, run } = await runtime();
  const { files } = await run(FilesInfo, { uris: [B] });
  expect(files).toHaveLength(1);
  expect(files[0]?.preview).toBeUndefined();
  h.sleep();
});

test("a file is asked about once, and a URI of no mount not at all", async () => {
  const { h, run } = await runtime();
  await run(FilesInfo, { uris: [A, A, "resource://nowhere/x"] });
  expect(asked).toEqual([[A]]);
  h.sleep();
});

test("a file hidden from the caller is neither asked about nor told of", async () => {
  const { h, run, api } = await runtime();
  await api("setRules", [{ path: "resource://notes/secret/**", mode: "hidden", agent: true }]);
  const agent = asAgent(await h.login("alice"), "helper");
  const { files } = await run(FilesInfo, { uris: [A, SECRET] }, agent);
  expect(files.map((f) => f.uri)).toEqual([A]);
  expect(asked).toEqual([[A]]);
  h.sleep();
});

test("a source that fails is logged and left out", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { h, run } = await runtime([broken, first]);
  const { files } = await run(FilesInfo, { uris: [A] });
  expect(files[0]?.statuses).toEqual([status("changed", "Changed")]);
  const logged = error.mock.calls.map((c) => String(c[0]));
  expect(logged.filter((m) => m.includes("test.broken did not answer"))).toHaveLength(2);
  h.sleep();
});

test("a source that never answers is left out", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const silent = defineFragment({
    id: "test.silent",
    contributes: [
      provide(FileStatus, {
        level: "workspace",
        create: () => ({ read: () => new Promise<never>(() => {}) }),
      }),
    ],
  });
  const { h, run } = await runtime([silent, first]);
  const began = Date.now();
  const { files } = await run(FilesInfo, { uris: [A] });
  expect(files[0]?.statuses).toHaveLength(1);
  expect(Date.now() - began).toBeGreaterThanOrEqual(SOURCE_TIMEOUT - 50);
  h.sleep();
}, 15_000);

test("the actions offered are those on the files together", async () => {
  const { h, run } = await runtime();
  const titles = async (uris: string[]) =>
    (await run(FileActionsFor, { uris })).actions.map((a) => a.title);
  expect(await titles([A])).toEqual(["One", "Any"]);
  expect(await titles([A, B])).toEqual(["Any"]);
  expect(await titles([])).toEqual([]);
  h.sleep();
});

test("a file's marks are told, for whoever sees it", async () => {
  const mark = { icon: "arrow-left-right", title: "Tied", lines: [], actions: [] };
  const marks = defineFragment({
    id: "test.marks",
    contributes: [
      provide(FileMarks, {
        level: "workspace",
        create: () => says({ [B]: [mark], [SECRET]: [mark] }),
      }),
    ],
  });
  const { run } = await runtime([marks]);
  expect(await run(FilesInfo, { uris: [A, B] })).toEqual({
    files: [{ uri: B, statuses: [], fields: [], marks: [mark] }],
  });
});

test("a file's base version is the first source's that has one", async () => {
  const bases = (id: string, texts: Record<string, string>) =>
    defineFragment({
      id,
      contributes: [provide(FileBaseline, { level: "workspace", create: () => says(texts) })],
    });
  const { run } = await runtime([bases("test.none", {}), bases("test.base", { [B]: "" })]);
  expect(await run(BaselineOf, { uri: A })).toEqual({});
  expect(await run(BaselineOf, { uri: B })).toEqual({ text: "" });
});
