// What the explorer shows of a document with versions (statewalker/statewalker-root#1075):
// through `system.files/info` and `system.files/actions-for`, as each member may see it.

import {
  type FileAction,
  FileActionsFor,
  type FileInfoEntry,
  FilesInfo,
} from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { ListVersions, SaveVersion } from "../src/api.js";
import { folder, onDisk, put, RT, start } from "./app.js";
import { docx } from "./fixtures.js";

const DOC = "resource://p/report.docx";
const OTHER = "resource://p/other.docx";

async function documents() {
  const dir = folder();
  put(dir, "report.docx", docx("one"));
  put(dir, "other.docx", docx("other"));
  put(dir, "notes.md", new TextEncoder().encode("notes"));
  const t = await start([onDisk(dir)]);
  const info = async (token: string, detailed = true) =>
    (
      await t.ok<{ files: FileInfoEntry[] }>(token, FilesInfo, {
        uris: [DOC, OTHER, "resource://p/notes.md", "resource://p"],
        detailed,
      })
    ).files.map((f) => [f.uri, f.fields.map((x) => `${x.title} ${x.value}`), f.statuses]);
  const offered = async (token: string, ...uris: string[]) =>
    (await t.ok<{ actions: FileAction[] }>(token, FileActionsFor, { uris })).actions;
  return { ...t, dir, info, offered };
}

test("a document's details say its newest version and whether it differs from the newest", async () => {
  const { dir, alice, ok, info } = await documents();
  expect(await info(alice)).toEqual([]);
  await ok(alice, SaveVersion, { uri: DOC });
  expect(await info(alice)).toEqual([[DOC, ["Version 1"], []]]);
  put(dir, "report.docx", docx("two"));
  expect(await info(alice)).toEqual([
    [
      DOC,
      ["Version 1"],
      [
        {
          severity: "changed",
          word: "Not saved",
          text: "The document changed since its last version.",
          run: {
            title: "Show versions",
            command: "org.statewalker.doc-versions/show",
            args: { uri: DOC },
          },
        },
      ],
    ],
  ]);
  // reading whole documents is not for a list
  expect(await info(alice, false)).toEqual([]);
  await ok(alice, SaveVersion, { uri: DOC, name: "Sent" });
  expect(await info(alice)).toEqual([[DOC, ["Version 2 · Sent"], []]]);
});

test("a change to a part hidden from a member is not told to them", async () => {
  const { h, dir, alice, bob, ok, info } = await documents();
  await ok(alice, SaveVersion, { uri: DOC });
  put(dir, "report.docx", docx("one", { media: true }));
  await h.api("runtime", RT, "setRules", [
    { path: `${DOC}/word/media`, mode: "hidden", user: "bob" },
  ]);
  expect((await info(alice))[0]?.[2]).toHaveLength(1);
  expect((await info(bob))[0]?.[2]).toHaveLength(0);
});

test("a document's versions are offered to whoever reads it, saving one to those who may write it", async () => {
  const { alice, carol, run, ok, offered } = await documents();
  const [show, action, ...more] = await offered(alice, DOC);
  expect(more).toEqual([]);
  expect(show).toMatchObject({ title: "Versions…", args: { uri: DOC } });
  expect(action).toMatchObject({ title: "Save a version" });
  expect(await offered(alice, DOC, OTHER)).toEqual([]);
  expect(await offered(alice, "resource://p/notes.md")).toEqual([]);
  expect((await offered(carol, DOC)).map((a) => a.title)).toEqual(["Versions…"]);
  expect((await run(alice, { id: action?.command ?? "" }, action?.args ?? {})).status).toBe(200);
  const { versions } = await ok<{ versions: unknown[] }>(alice, ListVersions, { uri: DOC });
  expect(versions).toHaveLength(1);
});
