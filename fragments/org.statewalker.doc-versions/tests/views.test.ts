// The views (statewalker/statewalker-root#863): a member's versions view of a document, theirs
// alone (`params.user`), filled as them (a part hidden from them is missing), its actions run as
// them, read again when the document changes.

import { Subscriber } from "@statewalker/core.host/testing";
import type { AnyFragment } from "@statewalker/core.sdk";
import compare from "@statewalker/fragment.compare";
import { expect, test } from "vitest";
import {
  NameVersion,
  RefreshVersions,
  SaveVersion,
  ShowBeside,
  ShowVersions,
  versionsView,
} from "../src/api.js";
import { folder, onDisk, put, RT, start } from "./app.js";
import { base64, docx } from "./fixtures.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

const DOC = "resource://p/report.docx";

async function twoVersions(extra: AnyFragment[] = []) {
  const dir = folder();
  put(dir, "report.docx", docx("Hello"));
  const t = await start([onDisk(dir)], extra);
  const a = await t.ok<{ id: string }>(t.alice, SaveVersion, { uri: DOC, message: "v1" });
  put(dir, "report.docx", docx("Hello again", { media: true }));
  const b = await t.ok<{ id: string }>(t.alice, SaveVersion, { uri: DOC, message: "v2" });
  return { ...t, dir, a: a.id, b: b.id };
}

/** Filled by the Show command: the last of its data is there. */
const filled = (m: Json) => typeof m?.error === "string" && m.labels;

test("a member's view: theirs alone, filled as them, its actions run as them", async () => {
  const { h, alice, bob, ok, b } = await twoVersions();
  await h.api("runtime", RT, "setRules", [
    { path: `${DOC}/word/media`, mode: "hidden", user: "bob" },
  ]);
  const aliceTab = new Subscriber("alice", await h.connectWith(alice, RT));
  const bobTab = new Subscriber("bob", await h.connectWith(bob, RT));

  const { surfaceId } = await ok<{ surfaceId: string }>(bob, ShowVersions, { uri: DOC });
  expect(surfaceId).toBe(versionsView("bob", DOC));
  await bobTab.until(() => filled(bobTab.model(surfaceId)));
  const model = bobTab.model(surfaceId) as Json;
  expect(model.labels["versions.save"]).toBe("Save a version");
  expect(model.name).toBe("report.docx");
  expect(model.versions.map((v: Json) => v.message)).toEqual(["v2", "v1"]);
  expect(aliceTab.model(surfaceId)).toBeUndefined();

  // bob may not rebuild the version that holds the picture: the refusal shows
  await bobTab.act(surfaceId, "restore", { id: b });
  await bobTab.until(() => /may not read/.test((bobTab.model(surfaceId) as Json)?.error ?? ""));

  // alice saves from her view: a version of her own
  const mine = await ok<{ surfaceId: string }>(alice, ShowVersions, { uri: DOC });
  await aliceTab.until(() => filled(aliceTab.model(mine.surfaceId)));
  await aliceTab.act(mine.surfaceId, "save", { message: "" });
  expect((aliceTab.model(mine.surfaceId) as Json).versions).toHaveLength(2);
});

test("saving from the view; the view goes stale when its document changes", async () => {
  const { h, alice, ok } = await twoVersions();
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowVersions, { uri: DOC });
  await tab.until(() => filled(tab.model(surfaceId)));
  await ok(
    alice,
    { id: "system.files/upload" },
    {
      uri: "resource://p",
      files: [{ name: "report.docx", base64: base64(docx("Third")) }],
      onClash: "replace",
    },
  );
  await tab.until(() => (tab.model(surfaceId) as Json)?.stale > 0);
  // the change stream takes a version of its own, once the burst is over
  for (let i = 0; i < 50 && (tab.model(surfaceId) as Json)?.versions?.length !== 3; i++) {
    await new Promise((r) => setTimeout(r, 100));
    await ok(alice, RefreshVersions, { uri: DOC });
  }
  expect((tab.model(surfaceId) as Json).versions).toHaveLength(3);
  await tab.act(surfaceId, "save", { message: "by hand" });
  await new Promise((r) => setTimeout(r, 50));
  const m = tab.model(surfaceId) as Json;
  // nothing changed since the change stream's version: no new one, no error
  expect(m.versions).toHaveLength(3);
  expect(m.error).toBe("");
});

test("a viewer's view: write actions are refused; it is read again, and compares", async () => {
  const { h, alice, carol, ok, a } = await twoVersions([compare]);
  const tab = new Subscriber("carol", await h.connectWith(carol, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(carol, ShowVersions, { uri: DOC });
  await tab.until(() => filled(tab.model(surfaceId)));
  expect(await tab.act(surfaceId, "restore", { id: a })).toMatchObject({ ok: false });
  expect(await tab.act(surfaceId, "save", { message: "x" })).toMatchObject({ ok: false });
  expect(((tab.model(surfaceId) as Json).versions as Json[]).map((v) => v.message)).toEqual([
    "v2",
    "v1",
  ]);
  await ok(alice, NameVersion, { uri: DOC, id: a, name: "Sent" });
  await tab.until(() => (tab.model(surfaceId) as Json).stale > 0);
  await ok(carol, RefreshVersions, { uri: DOC });
  await tab.until(() => (tab.model(surfaceId) as Json).versions[1].name === "Sent");
  await ok(carol, ShowBeside, { uri: DOC, from: a });
  await tab.until(() => [...tab.surfaces()].some((id) => id.startsWith("compare-")));
});

test("a file name with a colon is copied more than once", async () => {
  const dir = folder();
  put(dir, "Plan: Q1.docx", docx("Hello"));
  const { h, alice, ok } = await start([onDisk(dir)]);
  const uri = "resource://p/Plan: Q1.docx";
  const { id } = await ok<{ id: string }>(alice, SaveVersion, { uri });
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowVersions, { uri });
  await tab.until(() => filled(tab.model(surfaceId)));
  for (const name of ["Plan: Q1 (v1).docx", "Plan: Q1 (v1, 2).docx"]) {
    await tab.act(surfaceId, "copy", { id });
    await tab.until(() => (tab.model(surfaceId) as Json).copied === name);
  }
});

test("a member names a version, copies it beside the document, and compares two side by side", async () => {
  const { h, alice, ok, a, b } = await twoVersions([compare]);
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowVersions, { uri: DOC });
  await tab.until(() => filled(tab.model(surfaceId)));
  const model = () => tab.model(surfaceId) as Json;
  expect(model()).toMatchObject({ writable: true, comparable: true, changed: false });
  await tab.act(surfaceId, "name", { id: a, name: "  Sent to\n the client " });
  await tab.until(() => model().versions[1].name === "Sent to the client");
  await tab.act(surfaceId, "copy", { id: a });
  await tab.until(() => model().copied === "report (v1).docx");
  await tab.act(surfaceId, "copy", { id: a });
  await tab.until(() => model().copied === "report (v1, 2).docx");
  // what an action answers stays, and is no change to read again
  await new Promise((r) => setTimeout(r, 200));
  expect(model().copied).toBe("report (v1, 2).docx");
  const { stale } = model();
  await ok(alice, RefreshVersions, { uri: DOC });
  await new Promise((r) => setTimeout(r, 100));
  expect(model().stale).toBe(stale);
  await ok(alice, ShowBeside, { uri: DOC, from: a, to: b });
  await tab.until(() => [...tab.surfaces()].some((id) => id.startsWith("compare-")));
  const beside = [...tab.surfaces()].find((id) => id.startsWith("compare-")) as string;
  await tab.until(() => (tab.model(beside) as Json)?.before);
  expect(tab.model(beside)).toMatchObject({
    before: { version: a, label: "Sent to the client" },
    after: { version: b, label: "Version 2" },
  });
});

test("a document that can no longer be read says so, and keeps its versions; the title stays", async () => {
  const { h, dir, alice, ok } = await twoVersions();
  put(dir, "report.docx", new TextEncoder().encode("no archive"));
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowVersions, { uri: DOC });
  await tab.until(() => filled(tab.model(surfaceId)));
  expect(tab.model(surfaceId)).toMatchObject({ unreadable: true, error: "" });
  expect((tab.model(surfaceId) as Json).versions).toHaveLength(2);
  const title = (tab.model(surfaceId) as Json).title;
  await ok(alice, NameVersion, {
    uri: DOC,
    id: (tab.model(surfaceId) as Json).versions[0].id,
    name: "x",
  });
  await tab.until(() => (tab.model(surfaceId) as Json).stale > 0);
  expect((tab.model(surfaceId) as Json).title).toBe(title);
  expect(title).toBe("Versions: report.docx");
});
