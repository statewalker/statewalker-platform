// The formats (statewalker/statewalker-root#863): a document taken apart into its parts and put
// back together, byte for byte in every part; ODF's `mimetype` first and stored, as its readers
// require; a file that is no archive refused.

import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, test } from "vitest";
import { partDiff } from "../src/diff.js";
import { formatFor, ODF, OOXML } from "../src/formats.js";
import { docx, odt, PNG } from "./fixtures.js";

describe("OOXML", () => {
  test("a .docx in its parts and back", async () => {
    const parts = await OOXML.decompose(docx("Hello\nWorld", { media: true }));
    expect(Object.keys(parts).sort()).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "word/document.xml",
      "word/media/image1.png",
      "word/styles.xml",
    ]);
    expect(parts["word/media/image1.png"]).toEqual(PNG);
    const again = unzipSync(await OOXML.reconstruct(parts));
    expect(again).toEqual(parts);
  });

  test("a file that is no archive is refused", async () => {
    await expect(OOXML.decompose(new TextEncoder().encode("not a zip"))).rejects.toThrow(
      /not a .* archive/i,
    );
  });
});

describe("ODF", () => {
  test("an .odt in its parts and back, mimetype first and stored", async () => {
    const parts = await ODF.decompose(odt("Hello"));
    expect(Object.keys(parts).sort()).toEqual([
      "META-INF/manifest.xml",
      "content.xml",
      "mimetype",
      "styles.xml",
    ]);
    const zip = await ODF.reconstruct(parts);
    // the local header of the first entry: its name is "mimetype", its method 0 (stored)
    const view = new DataView(zip.buffer, zip.byteOffset);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(8, true)).toBe(0);
    const nameLength = view.getUint16(26, true);
    expect(new TextDecoder().decode(zip.subarray(30, 30 + nameLength))).toBe("mimetype");
    expect(unzipSync(zip)).toEqual(parts);
  });
});

test("formats by name", () => {
  expect(formatFor("report.docx")?.id).toBe("ooxml");
  expect(formatFor("sheet.XLSX")?.id).toBe("ooxml");
  expect(formatFor("letter.odt")?.id).toBe("odf");
  expect(formatFor("notes.md")).toBeUndefined();
});

test("a part may have any plain name, an object's own among them", async () => {
  const names = ["[Content_Types].xml", "constructor", "word/toString", "word/été.xml"];
  const parts = await OOXML.decompose(
    zipSync(Object.fromEntries(names.map((name) => [name, strToU8(name)]))),
  );
  const again = await OOXML.decompose(await OOXML.reconstruct(parts));
  expect(Object.keys(again).sort()).toEqual([...names].sort());
});

test("the change of a very large part is not written out", async () => {
  const text = (word: string) => strToU8(`<a>${`<b>${word}</b>`.repeat(150_000)}</a>`);
  const diff = await partDiff(undefined as never, "word/document.xml", text("x"), text("y"));
  expect(diff).toMatch(/^Binary files .* differ$/m);
});
