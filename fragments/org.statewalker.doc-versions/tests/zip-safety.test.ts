// Untrusted archives (statewalker/statewalker-root#863): a document is a ZIP its author made, so it
// is checked before it is unpacked (zip bombs: too many parts, a part or the whole too large) and
// its part names are checked (zip slip: an absolute path, `..`, `\`, names colliding once
// normalised, a part that is also a folder). A refused document is refused whole, records no
// version, and the refusal names none of its parts.

import { strToU8, zipSync } from "fflate";
import { afterEach, describe, expect, test } from "vitest";
import { ListVersions, SaveVersion, type Version } from "../src/api.js";
import { MAX_LINES, partDiff } from "../src/diff.js";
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

/** The archive with every entry of its directory changed by `change`. */
function declared(zip: Uint8Array, change: (view: DataView, at: number) => void): Uint8Array {
  const out = zip.slice();
  const view = new DataView(out.buffer);
  let at = view.getUint32(out.length - 6, true);
  while (view.getUint32(at, true) === 0x02014b50) {
    const next = at + 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true);
    change(view, at);
    at = next;
  }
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

  test("the sizes an archive declares are not believed", async () => {
    // each part of the directory: a size of 0
    const bomb = declared(
      base({ a: new Uint8Array(3_000_000), b: new Uint8Array(3_000_000) }),
      (view, at) => view.setUint32(at + 24, 0, true),
    );
    expect((await OOXML.decompose(bomb)).a).toHaveLength(3_000_000);
    LIMITS.part = 1_000_000;
    await expect(OOXML.decompose(bomb)).rejects.toThrow(/too large/);
    Object.assign(LIMITS, kept);
    LIMITS.size = 4_000_000;
    await expect(OOXML.decompose(bomb)).rejects.toThrow(/too large/);
  });

  test("many parts of the same packed bytes count each time", async () => {
    const files = Object.fromEntries(
      Array.from({ length: 2000 }, (_, i) => [`p${i}`, new Uint8Array(i ? 0 : 1024 * 1024)]),
    );
    const zip = zipSync(files);
    const first = declared(zip, () => {});
    const view = new DataView(first.buffer, first.byteOffset);
    let packed = 0;
    let offset = 0;
    const bomb = declared(zip, (v, at) => {
      if (!packed) {
        packed = view.getUint32(at + 20, true);
        offset = view.getUint32(at + 42, true);
      }
      v.setUint16(at + 10, 8, true);
      v.setUint32(at + 20, packed, true);
      v.setUint32(at + 24, 0, true);
      v.setUint32(at + 42, offset, true);
    });
    const from = performance.now();
    await expect(OOXML.decompose(bomb)).rejects.toThrow(/too large/);
    expect(performance.now() - from).toBeLessThan(5000);
  });

  test("too many folders: each is a tree to store", async () => {
    const deep = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [`${`${i}/`.repeat(20)}p`, strToU8("x")]),
    );
    await expect(OOXML.decompose(base(deep))).rejects.toThrow(/too large/);
    LIMITS.folders = 801;
    expect(Object.keys(await OOXML.decompose(base(deep)))).toHaveLength(41);
  });

  test("a large document is rebuilt in bounded time, to the same bytes each time", async () => {
    // two letters at random: what takes longest to pack well
    let seed = 7;
    const letters = () => {
      const bytes = new Uint8Array(4 * 1024 * 1024);
      for (let i = 0; i < bytes.length; i++) {
        seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
        bytes[i] = 97 + ((seed >>> 16) & 1);
      }
      return bytes;
    };
    const parts = { "[Content_Types].xml": strToU8("<Types/>"), a: letters(), b: letters() };
    const from = performance.now();
    const rebuilt = await OOXML.reconstruct(parts);
    expect(performance.now() - from).toBeLessThan(4000);
    const same = (a?: Uint8Array, b?: Uint8Array) => Buffer.compare(a ?? base(), b ?? base()) === 0;
    expect(same(await OOXML.reconstruct({ ...parts }), rebuilt)).toBe(true);
    const again = await OOXML.decompose(rebuilt);
    for (const [name, bytes] of Object.entries(parts)) expect(same(again[name], bytes)).toBe(true);
  });

  test("a document that takes too long to unpack is too large", async () => {
    LIMITS.time = -1;
    await expect(OOXML.decompose(base())).rejects.toThrow(/too large/);
  });
});

test("a part of very many lines only says that it differs", async () => {
  const lines = (n: number, last: string) => strToU8(`${"a\n".repeat(n)}${last}\n`);
  const diff = (n: number) => partDiff(undefined as never, "x.txt", lines(n, "b"), lines(n, "c"));
  expect(await diff(1000)).toContain("+c");
  expect(await diff(MAX_LINES)).toMatch(/differ/);
});

describe("zip slip", () => {
  const cases: [string, Uint8Array][] = [
    ["an absolute path", renamed(base({ "xx/evil": strToU8("x") }), "xx/evil", "/x/evil")],
    ["..", renamed(base({ "xx/evil": strToU8("x") }), "xx/evil", "../evil")],
    ["a backslash", renamed(base({ "xx/evil": strToU8("x") }), "xx/evil", "..\\evil")],
    ["a path too deep", base({ [`${"a/".repeat(40)}b`]: strToU8("x") })],
    ["a path too long", base({ ["a".repeat(1001)]: strToU8("x") })],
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
