// Versions taken by the change stream (statewalker/statewalker-root#863): a document that has
// versions gets a new one, by `auto`, whenever its file changes, unless the setting
// `org.statewalker.doc-versions/auto` is off; a document with none is left alone, and a restore's
// own write takes none of its own.

import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { ListVersions, RestoreVersion, SaveVersion, type Version } from "../src/api.js";
import { folder, onDisk, put, start } from "./app.js";
import { base64, docx } from "./fixtures.js";

const DOC = "resource://p/report.docx";
const Upload = { id: "system.files/upload" };

async function withDocument() {
  const dir = folder();
  put(dir, "report.docx", docx("one"));
  put(dir, "other.docx", docx("other"));
  const t = await start([onDisk(dir)]);
  const versionsOf = async (uri = DOC) =>
    (await t.ok<{ versions: Version[] }>(t.alice, ListVersions, { uri })).versions;
  /** The runtime writes the document (a page's upload): the change stream reports it. */
  const upload = (name: string, text: string) =>
    t.ok(t.alice, Upload, { uri: "resource://p", files: [{ name, base64: base64(docx(text)) }] });
  const until = async (fn: () => Promise<boolean>) => {
    for (let i = 0; i < 100; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error("timed out");
  };
  return { ...t, dir, versionsOf, upload, until };
}

test("a document with versions gets one whenever it changes; one without, none", async () => {
  const { ok, alice, versionsOf, upload, until } = await withDocument();
  await ok(alice, SaveVersion, { uri: DOC, message: "mine" });
  await upload("report.docx", "two");
  await until(async () => (await versionsOf()).length === 2);
  expect((await versionsOf())[0]).toMatchObject({ number: 2, author: "auto", message: "Changed" });
  await upload("other.docx", "changed");
  await new Promise((r) => setTimeout(r, 200));
  expect(await versionsOf("resource://p/other.docx")).toEqual([]);
});

test("a restore's write takes no version of its own", async () => {
  const { ok, alice, versionsOf, upload, until } = await withDocument();
  const first = await ok<{ id: string }>(alice, SaveVersion, { uri: DOC });
  await upload("report.docx", "two");
  await until(async () => (await versionsOf()).length === 2);
  await ok(alice, RestoreVersion, { uri: DOC, id: first.id });
  await new Promise((r) => setTimeout(r, 200));
  expect((await versionsOf()).map((v) => v.message)).toEqual([
    "Restored version 1",
    "Changed",
    "Saved",
  ]);
});

test("with the setting off, none", async () => {
  const { ok, alice, versionsOf, upload } = await withDocument();
  await ok(alice, SetSetting, { key: "org.statewalker.doc-versions/auto", value: false });
  await ok(alice, SaveVersion, { uri: DOC });
  await upload("report.docx", "two");
  await new Promise((r) => setTimeout(r, 200));
  expect(await versionsOf()).toHaveLength(1);
});
