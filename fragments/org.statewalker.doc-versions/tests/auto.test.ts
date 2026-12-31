// Versions taken by the change stream (statewalker/statewalker-root#863): a document that has
// versions gets a new one, by `auto`, once a burst of changes to its file is over, unless the
// setting `org.statewalker.doc-versions/auto` is off; a document with none is left alone; the
// fragment's own writes (a restore, a reconstruct) take none, so nothing loops; and every document
// keeps only the newest `keep` versions.

import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  ListVersions,
  NameVersion,
  ReconstructVersion,
  RestoreVersion,
  SaveVersion,
  type Version,
} from "../src/api.js";
import { TIMING } from "../src/auto.js";
import { folder, onDisk, put, start } from "./app.js";
import { base64, docx } from "./fixtures.js";

const DOC = "resource://p/report.docx";
const Upload = { id: "system.files/upload" };
/** Long enough for a burst to be over and its version taken. */
const settle = () => new Promise((r) => setTimeout(r, TIMING.debounce + 400));

async function withDocument() {
  const dir = folder();
  put(dir, "report.docx", docx("one"));
  put(dir, "other.docx", docx("other"));
  put(dir, "sub/report.docx", docx("another"));
  const t = await start([onDisk(dir)]);
  const versionsOf = async (uri = DOC) =>
    (await t.ok<{ versions: Version[] }>(t.alice, ListVersions, { uri })).versions;
  /** The runtime writes the document (a page's upload): the change stream reports it. */
  const upload = (name: string, text: string) =>
    t.ok(t.alice, Upload, {
      uri: "resource://p",
      files: [{ name, base64: base64(docx(text)) }],
      onClash: "replace",
    });
  return { ...t, dir, versionsOf, upload };
}

test("a document with versions gets one once a burst of changes is over; one without, none", async () => {
  const { ok, alice, versionsOf, upload } = await withDocument();
  await ok(alice, SaveVersion, { uri: DOC, message: "mine" });
  // five writes in a burst: one version, of the last
  for (const text of ["a", "b", "c", "d", "e"]) await upload("report.docx", text);
  await upload("other.docx", "changed");
  await settle();
  const versions = await versionsOf();
  expect(versions.map((v) => [v.number, v.author, v.message])).toEqual([
    [2, "alice", "Changed"],
    [1, "alice", "mine"],
  ]);
  expect(await versionsOf("resource://p/other.docx")).toEqual([]);
});

test("a version names the agent that wrote for a member", async () => {
  const { ok, alice, versionsOf } = await withDocument();
  await ok(alice, SaveVersion, { uri: DOC });
  // the agent copies the other document over this one
  await ok(
    asAgent(alice, "assistant"),
    { id: "system.files/copy-to" },
    {
      from: ["resource://p/sub/report.docx"],
      to: "resource://p",
      onClash: "replace",
    },
  );
  await settle();
  expect((await versionsOf()).map((v) => v.author)).toEqual(["alice (assistant)", "alice"]);
});

test("the fragment's own writes take no version: a restore and a reconstruct do not loop", async () => {
  const { ok, alice, versionsOf, upload } = await withDocument();
  const first = await ok<{ id: string }>(alice, SaveVersion, { uri: DOC });
  await upload("report.docx", "two");
  await settle();
  expect(await versionsOf()).toHaveLength(2);
  await ok(alice, RestoreVersion, { uri: DOC, id: first.id });
  await settle();
  await settle();
  // the present state is the change stream's version already: no "Before" one
  expect((await versionsOf()).map((v) => v.message)).toEqual([
    "Restored version 1",
    "Changed",
    "Saved",
  ]);
  // a reconstruct writes another file, which has no versions: none anywhere
  const made = await ok<{ uri: string }>(alice, ReconstructVersion, { uri: DOC, id: first.id });
  await settle();
  expect(await versionsOf(made.uri)).toEqual([]);
  expect(await versionsOf()).toHaveLength(3);
});

test("with the setting off, none", async () => {
  const { ok, alice, versionsOf, upload } = await withDocument();
  await ok(alice, SetSetting, { key: "org.statewalker.doc-versions/auto", value: false });
  await ok(alice, SaveVersion, { uri: DOC });
  await upload("report.docx", "two");
  await settle();
  expect(await versionsOf()).toHaveLength(1);
});

test("a document keeps its newest `keep` versions; the older are gone, the kept keep their ids and numbers", async () => {
  const { dir, ok, run, alice, versionsOf } = await withDocument();
  await ok(alice, SetSetting, { key: "org.statewalker.doc-versions/keep", value: "10" });
  const saved: { id: string; number: number }[] = [];
  for (let i = 1; i <= 12; i++) {
    put(dir, "report.docx", docx(`text ${i}`));
    saved.push(await ok(alice, SaveVersion, { uri: DOC, message: `v${i}` }));
  }
  const versions = await versionsOf();
  expect(versions.map((v) => v.number)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
  expect(versions.map((v) => v.id)).toEqual(
    saved
      .slice(2)
      .reverse()
      .map((s) => s.id),
  );
  const gone = await run(alice, RestoreVersion, { uri: DOC, id: saved[0]?.id });
  expect(gone.error).toMatch(/No version/);
});

test("a named version is kept for good, until its name is taken away", async () => {
  const { dir, ok, run, alice, bob, carol, versionsOf } = await withDocument();
  await ok(alice, SetSetting, { key: "org.statewalker.doc-versions/keep", value: "10" });
  const save = async (i: number, name?: string) => {
    put(dir, "report.docx", docx(`text ${i}`));
    return ok<{ id: string }>(alice, SaveVersion, { uri: DOC, ...(name ? { name } : {}) });
  };
  const first = await save(1, "Sent");
  const second = await save(2);
  await ok(bob, NameVersion, { uri: DOC, id: second.id, name: "Approved" });
  expect((await run(carol, NameVersion, { uri: DOC, id: second.id, name: "x" })).status).toBe(403);
  for (let i = 3; i <= 14; i++) await save(i);
  const kept = await versionsOf();
  expect(kept.map((v) => v.number)).toEqual([14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 2, 1]);
  expect(kept.slice(-2).map((v) => [v.id, v.name])).toEqual([
    [second.id, "Approved"],
    [first.id, "Sent"],
  ]);
  // what a kept version holds is all there
  await ok(alice, RestoreVersion, { uri: DOC, id: first.id });
  expect((await versionsOf())[0]).toMatchObject({ kind: "restored", of: 1 });
  await ok(alice, NameVersion, { uri: DOC, id: first.id, name: "" });
  await save(15);
  expect((await versionsOf()).map((v) => v.number)).not.toContain(1);
  // saving what the newest version holds already names that one
  const again = await ok<{ taken: boolean }>(alice, SaveVersion, { uri: DOC, name: "Final" });
  expect(again.taken).toBe(false);
  expect((await versionsOf())[0]?.name).toBe("Final");
});

test("a document whose name an address reads otherwise is followed, and copied beside itself", async () => {
  const { ok, alice, versionsOf, upload } = await withDocument();
  const uri = "resource://p/plan %231.docx";
  await upload("plan #1.docx", "one");
  await ok(alice, SaveVersion, { uri, message: "first" });
  await settle();
  await upload("plan #1.docx", "two");
  await settle();
  const versions = await versionsOf(uri);
  expect(versions).toHaveLength(2);
  const { uri: made } = await ok<{ uri: string }>(alice, ReconstructVersion, {
    uri,
    id: versions[1]?.id,
  });
  expect(made).toBe("resource://p/plan %231 (v1).docx");
}, 30_000);
