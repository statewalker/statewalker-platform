// Untrusted archives (statewalker/statewalker-root#863): a document is a ZIP its author made, so it
// is checked before it is unpacked (zip bombs: too many parts, a part or the whole too large) and
// its part names are checked (zip slip: an absolute path, `..`, `\`, names colliding once
// normalised, a part that is also a folder). A refused document is refused whole, records no
// version, and the refusal names none of its parts.

import { strToU8, zipSync } from "fflate";
import { afterEach, describe, expect, test } from "vitest";
import { ListVersions, SaveVersion, type Version } from "../src/api.js";
import { LIMITS, OOXML } from "../src/formats.js";
import { folder, onDisk, put, start } from "./app.js";
import { docx } from "./fixtures.js";

const kept = { ...LIMITS };
afterEach(() => Object.assign(LIMITS, kept));

/** The archive with every `from` in its names (local headers and directory) made `to`, of the
 * same length: a name fflate would not write itself. */
function renamed(zip: Uint8Array, from: string, to: string): Uint8Array {
  const a = new TextEncoder().encode(from);
  const b = new TextEncoder().encode(to);
  if (a.length !== b.length) throw new Error("same length only");
  const out = zip.slice();
  for (let i = 0; i + a.length <= out.length; i++)
    if (a.every((x, k) => out[i + k] === x)) out.set(b, i);
  return out;
}

const base = (extra: Record<string, Uint8Array> = {}) =>
  zipSync({ "[Content_Types].xml": strToU8("<Types/>"), ...extra });

describe("zip bombs", () => {
  test("too many parts, a part too large, the whole too large: refused before unpacking", async () => {
    LIMITS.parts = 3;
    await expect(
      OOXML.decompose(base({ a: strToU8("1"), b: strToU8("2"), c: strToU8("3") })),
    ).rejects.toThrow(/too large/);
    Object.assign(LIMITS, kept);
    LIMITS.part = 1024 * 1024;
    // a megabyte and one of zeros packs into a few hundred bytes
    const bomb = base({ "word/document.xml": new Uint8Array(1024 * 1024 + 1) });
    expect(bomb.length).toBeLessThan(5000);
    await expect(OOXML.decompose(bomb)).rejects.toThrow(/too large/);
    Object.assign(LIMITS, kept);
    LIMITS.size = 1024 * 1024;
    const many = base({ a: new Uint8Array(600_000), b: new Uint8Array(600_000) });
    await expect(OOXML.decompose(many)).rejects.toThrow(/too large/);
  });
});

describe("zip slip", () => {
  const cases: [string, Uint8Array][] = [
    ["an absolute path", renamed(base({ "xx/evil": strToU8("x") }), "xx/evil", "/x/evil")],
    ["..", renamed(base({ "xx/evil": strToU8("x") }), "xx/evil", "../evil")],
    ["a backslash", renamed(base({ "xx/evil": strToU8("x") }), "xx/evil", "..\\evil")],
    [".git", renamed(base({ "xxxx/HEAD": strToU8("x") }), "xxxx/HEAD", ".git/HEAD")],
    [
      "the same name twice",
      renamed(base({ "a.xml": strToU8("1"), "b.xml": strToU8("2") }), "b.xml", "a.xml"),
    ],
    [
      "names equal once case-folded",
      base({ "Word/A.xml": strToU8("1"), "word/a.xml": strToU8("2") }),
    ],
    [
      "names equal once NFC-normalised",
      base({ "caf\u00e9.xml": strToU8("1"), "cafe\u0301.xml": strToU8("2") }),
    ],
    ["a part that is also a folder", base({ word: strToU8("1"), "word/a.xml": strToU8("2") })],
  ];
  test.each(cases)("%s: refused, naming no part", async (_, zip) => {
    const refused = OOXML.decompose(zip);
    await expect(refused).rejects.toThrow(/archive holds/);
    await expect(refused).rejects.not.toThrow(/evil|HEAD|a\.xml|caf|word/);
  });
});

test("a refused document records no version; the refusal names nothing of it", async () => {
  const dir = folder();
  put(dir, "report.docx", renamed(docx("hi"), "word/styles.xml", "../e/styles.xml"));
  const { ok, run, alice } = await start([onDisk(dir)]);
  const uri = "resource://p/report.docx";
  const r = await run(alice, SaveVersion, { uri });
  expect([r.status, r.code]).toEqual([422, "not-a-document"]);
  expect(r.error).toMatch(/archive holds a part whose name is not a plain path/);
  expect(r.error).not.toMatch(/evil|styles/);
  expect((await ok<{ versions: Version[] }>(alice, ListVersions, { uri })).versions).toEqual([]);
  // once the document is sound, its first version is number 1
  put(dir, "report.docx", docx("hi"));
  expect(await ok(alice, SaveVersion, { uri })).toMatchObject({ number: 1, taken: true });
});
