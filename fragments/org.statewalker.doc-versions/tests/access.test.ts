// Access (statewalker/statewalker-root#863): versions are the caller's to reach at the document's
// URI (read to list, compare and download; write to save and restore), parts at
// `<document URI>/<part path>`. A hidden document answers 404, a hidden part is left out of what a
// command reports and a version holding one is never rebuilt for that caller; refusals name nothing
// hidden. An agent gets no more than its user.

import { asAgent } from "@statewalker/core.app-runtime/access";
import { describe, expect, test } from "vitest";
import {
  CompareVersions,
  DownloadVersion,
  ListParts,
  ListVersions,
  type PartChange,
  type PartInfo,
  ReconstructVersion,
  RestoreVersion,
  SaveVersion,
  type Version,
} from "../src/api.js";
import { folder, onDisk, put, RT, start } from "./app.js";
import { docx } from "./fixtures.js";

const DOC = "resource://p/report.docx";

/** A document with two versions, the second adding a picture. */
async function twoVersions() {
  const dir = folder();
  put(dir, "report.docx", docx("Hello"));
  const t = await start([onDisk(dir)]);
  const a = await t.ok<{ id: string }>(t.alice, SaveVersion, { uri: DOC, message: "v1" });
  put(dir, "report.docx", docx("Hello again", { media: true }));
  const b = await t.ok<{ id: string }>(t.alice, SaveVersion, { uri: DOC, message: "v2" });
  return { ...t, dir, a: a.id, b: b.id };
}

describe("members", () => {
  test("a viewer lists, compares and downloads; may not save, restore or reconstruct", async () => {
    const { carol, ok, run, a, b } = await twoVersions();
    const { versions } = await ok<{ versions: Version[] }>(carol, ListVersions, { uri: DOC });
    expect(versions.map((v) => v.message)).toEqual(["v2", "v1"]);
    await ok(carol, CompareVersions, { uri: DOC, from: a, to: b });
    await ok(carol, DownloadVersion, { uri: DOC, id: a });
    expect((await run(carol, SaveVersion, { uri: DOC })).status).toBe(403);
    expect((await run(carol, RestoreVersion, { uri: DOC, id: a })).status).toBe(403);
    expect((await run(carol, ReconstructVersion, { uri: DOC, id: a })).status).toBe(403);
  });

  test("an editor saves and restores", async () => {
    const { bob, ok, a } = await twoVersions();
    await ok(bob, RestoreVersion, { uri: DOC, id: a });
    const { versions } = await ok<{ versions: Version[] }>(bob, ListVersions, { uri: DOC });
    expect(versions[0]).toMatchObject({ message: "Restored version 1", author: "bob" });
  });

  test("a hidden document: every command a 404 that names nothing of it", async () => {
    const { h, bob, run, a, b } = await twoVersions();
    await h.api("runtime", RT, "setRules", [
      { path: "resource://p/report.docx", mode: "hidden", user: "bob" },
    ]);
    for (const [command, args] of [
      [ListVersions, { uri: DOC }],
      [ListParts, { uri: DOC, id: a }],
      [CompareVersions, { uri: DOC, from: a, to: b }],
      [DownloadVersion, { uri: DOC, id: a }],
      [SaveVersion, { uri: DOC }],
      [RestoreVersion, { uri: DOC, id: a }],
    ] as const) {
      const r = await run(bob, command, args);
      expect(r.status, command.id).toBe(404);
      expect(r.error ?? "", command.id).not.toMatch(/v1|v2|version/i);
    }
  });

  test("a hidden part: left out of parts and comparisons; no version holding it rebuilt", async () => {
    const { h, bob, ok, run, a, b } = await twoVersions();
    await h.api("runtime", RT, "setRules", [
      { path: "resource://p/report.docx/word/media", mode: "hidden", user: "bob" },
    ]);
    const parts = await ok<{ parts: PartInfo[] }>(bob, ListParts, { uri: DOC, id: b });
    expect(parts.parts.map((p) => p.path)).not.toContain("word/media/image1.png");
    const now = await ok<{ parts: PartInfo[] }>(bob, ListParts, { uri: DOC });
    expect(now.parts.map((p) => p.path)).not.toContain("word/media/image1.png");
    const { changes } = await ok<{ changes: PartChange[] }>(bob, CompareVersions, {
      uri: DOC,
      from: a,
      to: b,
    });
    expect(changes.map((c) => c.path)).toEqual(["word/document.xml"]);
    const diff = await run(bob, CompareVersions, {
      uri: DOC,
      from: a,
      to: b,
      path: "word/media/image1.png",
    });
    expect(diff.status).toBe(404);
    // the first version has no picture: rebuilt; the second has: refused, naming no part
    await ok(bob, DownloadVersion, { uri: DOC, id: a });
    const refused = await run(bob, DownloadVersion, { uri: DOC, id: b });
    expect(refused.status).toBe(403);
    expect(refused.error).not.toMatch(/media|image/);
    expect((await run(bob, RestoreVersion, { uri: DOC, id: b })).status).toBe(403);
  });
});

describe("agents", () => {
  test("an agent restores only a document it may write", async () => {
    const { h, alice, ok, run, a } = await twoVersions();
    const mine = asAgent(alice, "assistant");
    await h.api("runtime", RT, "setRules", [{ path: DOC, mode: "read", agent: true }]);
    expect((await run(mine, RestoreVersion, { uri: DOC, id: a })).status).toBe(403);
    expect((await run(mine, SaveVersion, { uri: DOC })).status).toBe(403);
    // its user still may
    await ok(alice, RestoreVersion, { uri: DOC, id: a });
  });

  test("an agent reads what its user reads, and no more", async () => {
    const { h, alice, bob, ok, run, a, b } = await twoVersions();
    const mine = asAgent(alice, "assistant");
    const { versions } = await ok<{ versions: Version[] }>(mine, ListVersions, { uri: DOC });
    expect(versions).toHaveLength(2);
    await h.api("runtime", RT, "setRules", [
      { path: "resource://p/report.docx", mode: "hidden", user: "bob" },
      { path: "resource://p/report.docx/word/media", mode: "hidden", agent: true },
    ]);
    // bob's agent: bob may not see the document, nor may it
    expect((await run(asAgent(bob, "assistant"), ListVersions, { uri: DOC })).status).toBe(404);
    // alice's agent: the picture hidden from agents is hidden from it, not from alice
    const parts = await ok<{ parts: PartInfo[] }>(mine, ListParts, { uri: DOC });
    expect(parts.parts.map((p) => p.path)).not.toContain("word/media/image1.png");
    const hers = await ok<{ parts: PartInfo[] }>(alice, ListParts, { uri: DOC });
    expect(hers.parts.map((p) => p.path)).toContain("word/media/image1.png");
    // it rebuilds the version without the picture, not the one with it
    await ok(mine, ReconstructVersion, { uri: DOC, id: a, to: "resource://p/copy.docx" });
    const refused = await run(mine, ReconstructVersion, {
      uri: DOC,
      id: b,
      to: "resource://p/copy2.docx",
    });
    expect(refused.status).toBe(403);
    // a page's download is no agent's tool (statewalker-platform#363)
    expect((await run(mine, DownloadVersion, { uri: DOC, id: a })).status).toBe(403);
  });
});
