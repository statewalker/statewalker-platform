// The views (statewalker/statewalker-root#863): a member's versions view of a document, theirs
// alone (`params.user`), filled as them (a part hidden from them is missing), its actions run as
// them, read again when the document changes.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { SaveVersion, ShowVersions, versionsView } from "../src/api.js";
import { folder, onDisk, put, RT, start } from "./app.js";
import { base64, docx } from "./fixtures.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

const DOC = "resource://p/report.docx";

async function twoVersions() {
  const dir = folder();
  put(dir, "report.docx", docx("Hello"));
  const t = await start([onDisk(dir)]);
  const a = await t.ok<{ id: string }>(t.alice, SaveVersion, { uri: DOC, message: "v1" });
  put(dir, "report.docx", docx("Hello again", { media: true }));
  const b = await t.ok<{ id: string }>(t.alice, SaveVersion, { uri: DOC, message: "v2" });
  return { ...t, dir, a: a.id, b: b.id };
}

const filled = (m: Json) => Array.isArray(m?.versions) && m.labels;

test("a member's view: theirs alone, filled as them, its actions run as them", async () => {
  const { h, alice, bob, ok, a, b } = await twoVersions();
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

  // compare: the picture hidden from bob is not among the changes; one part's diff
  await bobTab.act(surfaceId, "compare", { from: a, to: b });
  await bobTab.until(() => (bobTab.model(surfaceId) as Json)?.changes?.length > 0);
  expect((bobTab.model(surfaceId) as Json).changes.map((c: Json) => c.path)).toEqual([
    "word/document.xml",
  ]);
  await bobTab.act(surfaceId, "part", { path: "word/document.xml" });
  await bobTab.until(() =>
    /\+<w:t>Hello again/.test((bobTab.model(surfaceId) as Json)?.diff ?? ""),
  );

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
    },
  );
  await tab.until(() => (tab.model(surfaceId) as Json)?.stale > 0);
  // the change stream takes a version of its own, once the burst is over
  for (let i = 0; i < 50 && (tab.model(surfaceId) as Json)?.versions?.length !== 3; i++) {
    await new Promise((r) => setTimeout(r, 100));
    await tab.act(surfaceId, "refresh");
  }
  expect((tab.model(surfaceId) as Json).versions).toHaveLength(3);
  await tab.act(surfaceId, "save", { message: "by hand" });
  await new Promise((r) => setTimeout(r, 50));
  const m = tab.model(surfaceId) as Json;
  // nothing changed since the change stream's version: no new one, no error
  expect(m.versions).toHaveLength(3);
  expect(m.error).toBe("");
});

test("a viewer's view: its write actions are refused by the runtime, nothing changes", async () => {
  const { h, carol, ok, a } = await twoVersions();
  const tab = new Subscriber("carol", await h.connectWith(carol, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(carol, ShowVersions, { uri: DOC });
  await tab.until(() => filled(tab.model(surfaceId)));
  expect(await tab.act(surfaceId, "restore", { id: a })).toMatchObject({ ok: false });
  expect(await tab.act(surfaceId, "save", { message: "x" })).toMatchObject({ ok: false });
  expect(((tab.model(surfaceId) as Json).versions as Json[]).map((v) => v.message)).toEqual([
    "v2",
    "v1",
  ]);
});
