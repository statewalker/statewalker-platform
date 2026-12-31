// Versions by command (statewalker/statewalker-root#863): a document's versions saved, listed,
// compared part by part and reconstructed; restored, and the restore undone; the project's own
// `.git` and files never touched by the versions, which persist in the fragment's instance.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Rename } from "@statewalker/system.files/api";
import { unzipSync } from "fflate";
import { describe, expect, test, vi } from "vitest";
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
  ShowVersions,
  type Version,
} from "../src/api.js";
import { OOXML } from "../src/formats.js";
import { disk, folder, get, onDisk, put, start } from "./app.js";
import { docx, fromBase64, odt, partsOf, textOfDocx } from "./fixtures.js";

const DOC = "resource://p/report.docx";

async function withDocument() {
  const dir = folder();
  put(dir, "report.docx", docx("Hello\nWorld"));
  const t = await start([onDisk(dir)]);
  const save = (message: string) =>
    t.ok<{ id: string; taken: boolean; number: number }>(t.alice, SaveVersion, {
      uri: DOC,
      message,
    });
  const list = async () =>
    (await t.ok<{ versions: Version[]; changed: boolean }>(t.alice, ListVersions, { uri: DOC }))
      .versions;
  return { dir, ...t, save, list };
}

describe("versions", () => {
  test("saved, listed newest first; nothing changed, no new version", async () => {
    const { dir, save, list, ok, alice } = await withDocument();
    expect(await list()).toEqual([]);
    const first = await save("first draft");
    expect(first).toMatchObject({ taken: true, number: 1 });
    expect(await save("again")).toEqual({ id: first.id, taken: false, number: 1 });
    put(dir, "report.docx", docx("Hello\nThere", { media: true }));
    expect((await ok<{ changed: boolean }>(alice, ListVersions, { uri: DOC })).changed).toBe(true);
    const second = await save("second");
    const versions = await list();
    expect(versions.map((v) => [v.number, v.message, v.author])).toEqual([
      [2, "second", "alice"],
      [1, "first draft", "alice"],
    ]);
    expect(versions[0]?.id).toBe(second.id);
    expect((await ok<{ changed: boolean }>(alice, ListVersions, { uri: DOC })).changed).toBe(false);
    // nothing of the versions in the project's folder
    expect(readdirSync(dir).sort()).toEqual(["report.docx"]);
  });

  test("parts of a version, and of the file as it is now", async () => {
    const { save, ok, alice } = await withDocument();
    const { id } = await save("v1");
    const { parts } = await ok<{ parts: PartInfo[] }>(alice, ListParts, { uri: DOC, id });
    expect(parts.map((p) => p.path)).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "word/document.xml",
      "word/styles.xml",
    ]);
    const now = await ok<{ parts: PartInfo[] }>(alice, ListParts, { uri: DOC });
    expect(now.parts).toEqual(parts);
  });

  test("compared part by part, with one part's text diff", async () => {
    const { dir, save, ok, alice } = await withDocument();
    const a = await save("v1");
    put(dir, "report.docx", docx("Hello\nThere", { media: true }));
    const b = await save("v2");
    const { changes, diff } = await ok<{ changes: PartChange[]; diff?: string }>(
      alice,
      CompareVersions,
      { uri: DOC, from: a.id, to: b.id, path: "word/document.xml" },
    );
    expect(changes.map((c) => [c.path, c.change])).toEqual([
      ["word/document.xml", "modified"],
      ["word/media/image1.png", "added"],
    ]);
    expect(diff).toContain("-<w:t>World</w:t>");
    expect(diff).toContain("+<w:t>There</w:t>");
    // against the file as it is now: a part removed
    put(dir, "report.docx", docx("Hello\nThere"));
    const now = await ok<{ changes: PartChange[] }>(alice, CompareVersions, {
      uri: DOC,
      from: b.id,
    });
    expect(now.changes).toEqual([{ path: "word/media/image1.png", change: "removed", before: 11 }]);
  });

  test("any version reconstructed: beside the document, at a path, or downloaded", async () => {
    const { dir, save, ok, run, alice } = await withDocument();
    const a = await save("v1");
    put(dir, "report.docx", docx("Changed", { media: true }));
    await save("v2");
    const made = await ok<{ uri: string }>(alice, ReconstructVersion, { uri: DOC, id: a.id });
    expect(made.uri).toBe(`resource://p/report (v1).docx`);
    expect(textOfDocx(get(dir, "report (v1).docx"))).toBe("Hello\nWorld");
    expect(partsOf(get(dir, "report (v1).docx"))).toEqual(partsOf(docx("Hello\nWorld")));
    // a file there is not overwritten
    const again = await run(alice, ReconstructVersion, { uri: DOC, id: a.id });
    expect([again.status, again.code]).toEqual([422, "exists"]);
    expect(again.error).toBe("resource://p/report (v1).docx exists");
    await ok(alice, ReconstructVersion, { uri: DOC, id: a.id, to: "resource://p/old/first.docx" });
    expect(textOfDocx(get(dir, "old/first.docx"))).toBe("Hello\nWorld");
    const down = await ok<{ name: string; base64: string }>(alice, DownloadVersion, {
      uri: DOC,
      id: a.id,
    });
    expect(down.name).toBe("report (v1).docx");
    expect(unzipSync(fromBase64(down.base64))).toEqual(partsOf(docx("Hello\nWorld")));
  });

  test("restored, the state before saved first; restoring that undoes it", async () => {
    const { dir, save, list, ok, alice } = await withDocument();
    const a = await save("v1");
    put(dir, "report.docx", docx("Ruined"));
    const restored = await ok<{ before: string; id: string }>(alice, RestoreVersion, {
      uri: DOC,
      id: a.id,
    });
    expect(textOfDocx(get(dir, "report.docx"))).toBe("Hello\nWorld");
    expect((await list()).map((v) => v.message)).toEqual([
      "Restored version 1",
      "Before restoring version 1",
      "v1",
    ]);
    await ok(alice, RestoreVersion, { uri: DOC, id: restored.before });
    expect(textOfDocx(get(dir, "report.docx"))).toBe("Ruined");
  });

  test("an outside write during a restore is saved as a version, never overwritten unsaved (#379)", async () => {
    const { dir, save, list, ok, alice } = await withDocument();
    const a = await save("v1");
    put(dir, "report.docx", docx("Ruined"));
    // an outside write lands after restore read the file, before it writes the restored one
    const reconstruct = OOXML.reconstruct;
    const spy = vi.spyOn(OOXML, "reconstruct").mockImplementationOnce(async (parts) => {
      put(dir, "report.docx", docx("Outside"));
      return reconstruct(parts);
    });
    try {
      await ok(alice, RestoreVersion, { uri: DOC, id: a.id });
    } finally {
      spy.mockRestore();
    }
    expect(textOfDocx(get(dir, "report.docx"))).toBe("Hello\nWorld");
    // the outside write is one of the versions: a restore of it brings it back
    const texts: string[] = [];
    for (const v of await list()) {
      const { base64 } = await ok<{ base64: string }>(alice, DownloadVersion, {
        uri: DOC,
        id: v.id,
      });
      texts.push(textOfDocx(fromBase64(base64)));
    }
    expect(texts).toContain("Outside");
  });

  test("an .odt has versions too", async () => {
    const dir = folder();
    put(dir, "letter.odt", odt("Dear"));
    const { ok, alice } = await start([onDisk(dir)]);
    const uri = "resource://p/letter.odt";
    const a = await ok<{ id: string }>(alice, SaveVersion, { uri });
    put(dir, "letter.odt", odt("Dear friend"));
    await ok(alice, SaveVersion, { uri });
    const { changes } = await ok<{ changes: PartChange[] }>(alice, CompareVersions, {
      uri,
      from: a.id,
    });
    expect(changes.map((c) => c.path)).toEqual(["content.xml"]);
  });

  test("refusals: no format, no such file, an unknown version", async () => {
    const dir = folder();
    put(dir, "notes.md", new TextEncoder().encode("# hi"));
    put(dir, "fake.docx", new TextEncoder().encode("not a zip"));
    put(dir, "report.docx", docx("x"));
    const { run, alice } = await start([onDisk(dir)]);
    const md = await run(alice, SaveVersion, { uri: "resource://p/notes.md" });
    // declared errors (statewalker/statewalker-root#1009): their code, data and message
    expect([md.status, md.code, md.data]).toEqual([422, "no-format", { name: "notes.md" }]);
    expect(md.error).toBe("No document format takes notes.md");
    const fake = await run(alice, SaveVersion, { uri: "resource://p/fake.docx" });
    expect(fake.code).toBe("not-a-document");
    expect(fake.error).toMatch(
      /^fake\.docx cannot be taken apart: .*not an? Office Open XML archive/,
    );
    const none = await run(alice, SaveVersion, { uri: "resource://p/none.docx" });
    expect([none.code, none.data]).toEqual(["no-file", { uri: "resource://p/none.docx" }]);
    expect(none.error).toMatch(/No file/);
    const id = "0".repeat(40);
    const unknown = await run(alice, RestoreVersion, { uri: DOC, id });
    expect([unknown.code, unknown.data]).toEqual(["unknown-version", { id, name: "report.docx" }]);
    expect(unknown.error).toMatch(/No version/);
    // the input's schema: a document's URI, and no other argument
    const bad = await run(alice, SaveVersion, { uri: "report.docx" });
    expect([bad.status, bad.code]).toEqual([400, "invalid-input"]);
    expect(existsSync(join(dir, ".git"))).toBe(false);
  });
});

test("versions persist: another host on the same storage lists them", async () => {
  const dir = folder();
  put(dir, "report.docx", docx("Hello"));
  const data = disk();
  const first = await start([onDisk(dir)], [], data);
  const kept = await first.ok<{ id: string }>(first.alice, SaveVersion, {
    uri: DOC,
    message: "kept",
  });
  // a new host process, its Durable Objects' storages on the same disk
  await first.h.close();
  const second = await start([onDisk(dir)], [], data);
  const { versions } = await second.ok<{ versions: Version[] }>(second.alice, ListVersions, {
    uri: DOC,
  });
  expect(versions.map((v) => [v.id, v.message])).toEqual([[kept.id, "kept"]]);
});

test("reconstruct writes only inside the document's project: `..`, absolute, `\\` and another mount refused", async () => {
  const dir = folder();
  const other = folder();
  put(dir, "docs/report.docx", docx("Hello"));
  const { ok, run, alice } = await start([onDisk(dir), onDisk(other, "q")]);
  const uri = "resource://p/docs/report.docx";
  const { id } = await ok<{ id: string }>(alice, SaveVersion, { uri });
  for (const to of [
    "../escaped.docx",
    "a/../../escaped.docx",
    "/abs.docx",
    "file:///tmp/abs.docx",
    "a\\b.docx",
    "resource://q/elsewhere.docx",
    "resource://p/../q/elsewhere.docx",
    "resource://p//double.docx",
  ]) {
    const r = await run(alice, ReconstructVersion, { uri, id, to });
    expect(r.status, to).not.toBe(200);
    // refused before anything: the declared error, or a refusal of access
    if (r.status === 422) expect([r.code, r.data], to).toEqual(["bad-target", { to }]);
  }
  expect(readdirSync(dir).sort()).toEqual(["docs"]);
  expect(readdirSync(join(dir, "docs"))).toEqual(["report.docx"]);
  expect(readdirSync(other)).toEqual([]);
  // a path beside the document, and a URI in its mount
  await ok(alice, ReconstructVersion, { uri, id, to: "old/first.docx" });
  await ok(alice, ReconstructVersion, { uri, id, to: "resource://p/top.docx" });
  expect(textOfDocx(get(dir, "docs/old/first.docx"))).toBe("Hello");
  expect(textOfDocx(get(dir, "top.docx"))).toBe("Hello");
});

test("a restore over a file that cannot be taken apart is refused, and the file is kept", async () => {
  const { dir, save, run, list, alice } = await withDocument();
  const a = await save("v1");
  // the present file: no archive (an oversize or damaged one is refused the same way)
  const precious = new TextEncoder().encode("hours of work, not a zip");
  put(dir, "report.docx", precious);
  const r = await run(alice, RestoreVersion, { uri: DOC, id: a.id });
  expect([r.status, r.code, r.data]).toEqual([422, "unreadable", { name: "report.docx" }]);
  expect(r.error).toMatch(/cannot be taken apart/);
  expect(get(dir, "report.docx")).toEqual(precious);
  expect((await list()).map((v) => v.message)).toEqual(["v1"]);
});

test("the versions follow a document that is renamed, and a folder that is moved", async () => {
  const dir = folder();
  put(dir, "offers/roof.docx", docx("Agreed"));
  const t = await start([onDisk(dir)]);
  const at = (path: string) => `resource://p/${path}`;
  const named = async (uri: string) =>
    (await t.ok<{ versions: { name?: string }[] }>(t.alice, ListVersions, { uri })).versions.map(
      (v) => v.name,
    );
  await t.ok(t.alice, SaveVersion, { uri: at("offers/roof.docx"), name: "Agreed in March" });
  await t.ok(t.alice, ShowVersions, { uri: at("offers/roof.docx") });
  await t.ok(t.alice, Rename, { uri: at("offers/roof.docx"), name: "house 1%.docx" });
  expect(await named(at("offers/house 1%25.docx"))).toEqual(["Agreed in March"]);
  await t.ok(t.alice, Rename, { uri: at("offers"), name: "old" });
  expect(await named(at("old/house 1%25.docx"))).toEqual(["Agreed in March"]);
  // another document of the first name starts without them
  put(dir, "offers/roof.docx", docx("New"));
  expect(await named(at("offers/roof.docx"))).toEqual([]);
});
