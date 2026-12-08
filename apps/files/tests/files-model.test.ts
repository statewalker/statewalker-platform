// The files fragment's pure parts (fragments/files/client/model.ts): file URIs, MIME types, the
// editor a file opens in, free names for copies, and the explorer's order.
import { describe, expect, it } from "vitest";
import {
  basenameOf,
  checkName,
  type EditorData,
  editorsFor,
  FilesError,
  formatSize,
  freeName,
  fromBase64,
  isMountRoot,
  isTextType,
  isWithin,
  mimeTypeOf,
  mountOf,
  parentOf,
  pathOf,
  rebase,
  sortEntries,
  toBase64,
  toUri,
  uriOf,
} from "../fragments/files/client/model.js";

describe("file URIs", () => {
  it("name composite paths, encoded segment by segment", () => {
    expect(uriOf("/browser/notes/a b.md")).toBe("file:///browser/notes/a%20b.md");
    expect(pathOf("file:///browser/notes/a%20b.md")).toBe("/browser/notes/a b.md");
    expect(pathOf("file:///")).toBe("/");
    expect(toUri("browser/x.md")).toBe("file:///browser/x.md");
    expect(toUri(" file:///temp//y.md ")).toBe("file:///temp/y.md");
  });

  it("refuse other schemes and dot segments", () => {
    expect(() => pathOf("https://x/y")).toThrow(FilesError);
    expect(() => pathOf("file:///browser/../etc")).toThrow(FilesError);
    expect(() => pathOf("file:///browser/a%2Fb")).toThrow(FilesError);
  });

  it("know their mount, parent and name", () => {
    expect(mountOf("file:///browser/a/b.md")).toBe("browser");
    expect(mountOf("file:///")).toBeUndefined();
    expect(isMountRoot("file:///temp")).toBe(true);
    expect(isMountRoot("file:///temp/x")).toBe(false);
    expect(parentOf("file:///browser/a/b.md")).toBe("file:///browser/a");
    expect(parentOf("file:///browser")).toBe("file:///");
    expect(basenameOf("file:///browser/a/b.md")).toBe("b.md");
  });

  it("follow a moved folder", () => {
    expect(isWithin("file:///browser/a/b.md", "file:///browser/a")).toBe(true);
    expect(isWithin("file:///browser/ab", "file:///browser/a")).toBe(false);
    expect(rebase("file:///browser/a/b.md", "file:///browser/a", "file:///temp/c")).toBe(
      "file:///temp/c/b.md",
    );
    expect(rebase("file:///browser/x.md", "file:///browser/a", "file:///temp/c")).toBe(
      "file:///browser/x.md",
    );
  });

  it("take names without separators", () => {
    expect(checkName("  notes.md ")).toBe("notes.md");
    expect(() => checkName("a/b")).toThrow(FilesError);
    expect(() => checkName("..")).toThrow(FilesError);
    expect(() => checkName("")).toThrow(FilesError);
  });
});

describe("file types", () => {
  it("come from the extension, contributed types winning", () => {
    expect(mimeTypeOf("README.MD")).toBe("text/markdown");
    expect(mimeTypeOf("x.unknown")).toBe("application/octet-stream");
    const csv = { mimeType: "text/csv", extensions: [".csv"] };
    expect(mimeTypeOf("t.csv", [csv])).toBe("text/csv");
    expect(mimeTypeOf("Makefile", [{ mimeType: "text/x-makefile", filenames: ["Makefile"] }])).toBe(
      "text/x-makefile",
    );
    expect(mimeTypeOf("a.md", [{ mimeType: "text/x-mine", extensions: [".md"] }])).toBe(
      "text/x-mine",
    );
  });

  it("tell text from binary", () => {
    expect(isTextType("text/markdown")).toBe(true);
    expect(isTextType("image/svg+xml")).toBe(true);
    expect(isTextType("image/png")).toBe(false);
    expect(
      isTextType("application/x-thing", [{ mimeType: "application/x-thing", binary: false }]),
    ).toBe(true);
  });
});

describe("editors for a file", () => {
  const text: EditorData = {
    id: "text",
    title: "Text Editor",
    view: "t/editor",
    mimeTypes: ["text/*"],
  };
  const md: EditorData = {
    id: "md",
    title: "Markdown Preview",
    view: "m/preview",
    mimeTypes: ["text/markdown"],
  };
  const image: EditorData = {
    id: "img",
    title: "Image",
    view: "i/viewer",
    mimeTypes: ["image/*"],
    priority: 5,
  };

  it("put an exact MIME type before a wildcard, the first being the default", () => {
    const choices = editorsFor([text, md, image], "text/markdown", "a.md");
    expect(choices.map((c) => [c.id, c.default])).toEqual([
      ["md", true],
      ["text", false],
    ]);
  });

  it("order by priority first, and match extensions", () => {
    const low = { ...md, priority: -1 };
    expect(editorsFor([text, low], "text/markdown", "a.md").map((c) => c.id)).toEqual([
      "text",
      "md",
    ]);
    const byExt: EditorData = {
      id: "ext",
      title: "Ext",
      view: "e/v",
      mimeTypes: [],
      extensions: [".foo"],
    };
    expect(editorsFor([byExt], "application/octet-stream", "x.FOO").map((c) => c.id)).toEqual([
      "ext",
    ]);
    expect(editorsFor([text, md], "image/png", "a.png")).toEqual([]);
  });
});

describe("names and order", () => {
  it("find a free name for copies", () => {
    expect(freeName("a.md", new Set())).toBe("a.md");
    expect(freeName("a.md", new Set(["a.md"]))).toBe("a copy.md");
    expect(freeName("a.md", new Set(["a.md", "a copy.md"]))).toBe("a copy 2.md");
    expect(freeName("v1.2", new Set(["v1.2"]), true)).toBe("v1.2 copy");
  });

  it("sort folders first, numbers in order", () => {
    const entries = [
      { name: "b10.md", kind: "file" as const },
      { name: "b2.md", kind: "file" as const },
      { name: "Zeta", kind: "directory" as const },
      { name: "alpha.md", kind: "file" as const },
    ];
    expect(sortEntries(entries).map((e) => e.name)).toEqual([
      "Zeta",
      "alpha.md",
      "b2.md",
      "b10.md",
    ]);
    expect(sortEntries(entries, false).map((e) => e.name)).toEqual([
      "alpha.md",
      "b2.md",
      "b10.md",
      "Zeta",
    ]);
  });

  it("format sizes and round-trip base64", () => {
    expect(formatSize(12)).toBe("12 B");
    expect(formatSize(1536)).toBe("1.5 KB");
    expect(formatSize(5 * 1024 * 1024)).toBe("5.0 MB");
    const bytes = new Uint8Array([0, 1, 254, 255, 128]);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });
});
