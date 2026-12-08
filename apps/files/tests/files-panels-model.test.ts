// The pure parts of the file panels, the drop transfers and the default editors
// (fragments/files/client/panel-model.ts, transfer.ts, default-editor.ts).
import { describe, expect, it } from "vitest";
import {
  associationFor,
  parseAssociations,
  resolveEditors,
  setAssociation,
} from "../fragments/files/client/default-editor.js";
import type { EditorData } from "../fragments/files/client/model.js";
import {
  compareEntries,
  crumbsOf,
  parentWithin,
  toggleSort,
} from "../fragments/files/client/panel-model.js";
import { dropOptions, invalidDrop, planTransfer } from "../fragments/files/client/transfer.js";

const file = (name: string, size = 0, mtime = 0) => ({ name, kind: "file" as const, size, mtime });
const dir = (name: string) => ({ name, kind: "directory" as const, size: 0, mtime: 0 });

describe("a panel's order", () => {
  it("keeps folders first in both directions and sorts by the column, then the name", () => {
    const entries = [file("b.md", 30, 1), dir("z"), file("a10.md", 10, 3), file("a2.md", 20, 2)];
    const names = (column: "name" | "size" | "modified" | "type", direction: "asc" | "desc") =>
      [...entries].sort(compareEntries({ column, direction })).map((e) => e.name);
    expect(names("name", "asc")).toEqual(["z", "a2.md", "a10.md", "b.md"]);
    expect(names("name", "desc")).toEqual(["z", "b.md", "a10.md", "a2.md"]);
    expect(names("size", "asc")).toEqual(["z", "a10.md", "a2.md", "b.md"]);
    expect(names("modified", "desc")).toEqual(["z", "a10.md", "a2.md", "b.md"]);
  });

  it("sorts by type (the extension), ties by name", () => {
    const entries = [file("b.ts"), file("a.md"), file("c.md"), dir("d")];
    expect(
      entries.sort(compareEntries({ column: "type", direction: "asc" })).map((e) => e.name),
    ).toEqual(["d", "a.md", "c.md", "b.ts"]);
  });

  it("reverses the active column and starts another ascending", () => {
    expect(toggleSort({ column: "name", direction: "asc" }, "name")).toEqual({
      column: "name",
      direction: "desc",
    });
    expect(toggleSort({ column: "name", direction: "desc" }, "size")).toEqual({
      column: "size",
      direction: "asc",
    });
  });
});

describe("a panel's breadcrumb", () => {
  it("runs from the mount root down to the folder", () => {
    expect(crumbsOf("file:///browser/notes/a%20b")).toEqual([
      "file:///browser",
      "file:///browser/notes",
      "file:///browser/notes/a%20b",
    ]);
    expect(crumbsOf("file:///temp")).toEqual(["file:///temp"]);
  });

  it("goes up to the mount root, never above it", () => {
    expect(parentWithin("file:///browser/notes")).toBe("file:///browser");
    expect(parentWithin("file:///browser")).toBeUndefined();
  });
});

describe("a drop", () => {
  const sources = [
    { uri: "file:///browser/a.md", kind: "file" as const },
    { uri: "file:///browser/docs", kind: "directory" as const },
  ];

  it("refuses a folder dropped into itself or below it", () => {
    expect(invalidDrop(sources, "file:///browser/docs/sub")?.uri).toBe("file:///browser/docs");
    expect(invalidDrop(sources, "file:///browser/docs")?.uri).toBe("file:///browser/docs");
    expect(invalidDrop(sources, "file:///temp")).toBeUndefined();
  });

  it("offers Copy and Move, only Copy onto the sources' own folder", () => {
    expect(dropOptions(sources, "file:///temp")).toEqual(["copy", "move"]);
    expect(dropOptions(sources, "file:///browser")).toEqual(["copy"]);
  });

  it("plans the clash choices: replace, keep both, skip", () => {
    const existing = new Set(["a.md", "docs"]);
    const plan = (clash: "replace" | "keep-both" | "skip") =>
      planTransfer({ sources, target: "file:///temp", existing, op: "move", clash });
    expect(plan("replace").steps).toEqual([
      { op: "move", from: "file:///browser/a.md", to: "file:///temp/a.md", replace: true },
      { op: "move", from: "file:///browser/docs", to: "file:///temp/docs", replace: true },
    ]);
    expect(plan("keep-both").steps.map((s) => s.to)).toEqual([
      "file:///temp/a%20copy.md",
      "file:///temp/docs%20copy",
    ]);
    const skipped = plan("skip");
    expect(skipped.steps).toEqual([]);
    expect(skipped.skipped).toEqual(["file:///browser/a.md", "file:///browser/docs"]);
  });

  it("never replaces an entry that holds the source: it keeps both instead", () => {
    // T/d/d dropped onto T, Replace: removing T/d first would delete the source with it.
    for (const op of ["move", "copy"] as const) {
      const plan = planTransfer({
        sources: [{ uri: "file:///browser/T/d/d", kind: "directory" }],
        target: "file:///browser/T",
        existing: new Set(["d"]),
        op,
        clash: "replace",
      });
      expect(plan.steps).toEqual([
        { op, from: "file:///browser/T/d/d", to: "file:///browser/T/d%20copy", replace: false },
      ]);
    }
  });

  it("never replaces an entry that holds a later source of the batch either", () => {
    // A/d replacing T/d would delete T/d/f, moved by the next step.
    const plan = planTransfer({
      sources: [
        { uri: "file:///browser/A/d", kind: "directory" },
        { uri: "file:///browser/T/d/f", kind: "file" },
      ],
      target: "file:///browser/T",
      existing: new Set(["d"]),
      op: "move",
      clash: "replace",
    });
    expect(plan.steps).toEqual([
      { op: "move", from: "file:///browser/A/d", to: "file:///browser/T/d%20copy", replace: false },
      { op: "move", from: "file:///browser/T/d/f", to: "file:///browser/T/f", replace: false },
    ]);
  });

  it("copies onto the own folder under free names, and never overwrites what the batch wrote", () => {
    const own = planTransfer({
      sources: [{ uri: "file:///browser/a.md", kind: "file" }],
      target: "file:///browser",
      existing: new Set(["a.md"]),
      op: "copy",
      clash: "replace",
    });
    expect(own.steps).toEqual([
      {
        op: "copy",
        from: "file:///browser/a.md",
        to: "file:///browser/a%20copy.md",
        replace: false,
      },
    ]);
    const twice = planTransfer({
      sources: [
        { uri: "file:///browser/x/a.md", kind: "file" },
        { uri: "file:///browser/y/a.md", kind: "file" },
      ],
      target: "file:///temp",
      existing: new Set(),
      op: "copy",
      clash: "replace",
    });
    expect(twice.steps.map((s) => [s.to, s.replace])).toEqual([
      ["file:///temp/a.md", false],
      ["file:///temp/a%20copy.md", false],
    ]);
  });
});

describe("default editors", () => {
  const editors: EditorData[] = [
    { id: "text", title: "Text Editor", view: "t/editor", mimeTypes: ["text/*"] },
    {
      id: "markdown",
      title: "Markdown Editor",
      view: "m/editor",
      mimeTypes: ["text/markdown"],
      priority: 10,
    },
    {
      id: "portable-text",
      title: "Rich Text",
      view: "p/editor",
      mimeTypes: ["text/markdown"],
      priority: 5,
    },
    { id: "image", title: "Image Viewer", view: "i/viewer", mimeTypes: ["image/*"], priority: 10 },
  ];
  const ids = (list: { id: string; default: boolean }[]) =>
    list.map((e) => `${e.id}${e.default ? "*" : ""}`);

  it("parses associations, file name globs and MIME types", () => {
    expect(parseAssociations("*.md=portable-text, image/*=image ,, bad")).toEqual([
      { pattern: "*.md", editor: "portable-text" },
      { pattern: "image/*", editor: "image" },
    ]);
    const list = parseAssociations("*.md=portable-text, image/*=image, text/markdown=text");
    expect(associationFor(list, "a.MD", "text/markdown")).toBe("portable-text");
    expect(associationFor(list, "b.png", "image/png")).toBe("image");
    expect(associationFor(list, "c.markdown", "text/markdown")).toBe("text");
    expect(associationFor(list, "d.ts", "text/typescript")).toBeUndefined();
  });

  it("sets one association, replacing the same pattern", () => {
    expect(setAssociation("", "*.md", "text")).toBe("*.md=text");
    expect(setAssociation("image/*=image, *.md=text", "*.md", "portable-text")).toBe(
      "image/*=image, *.md=portable-text",
    );
    expect(setAssociation("image/*=image, *.md=text", "*.md", undefined)).toBe("image/*=image");
  });

  it("picks the association, then the Markdown setting, then the priorities", () => {
    expect(ids(resolveEditors(editors, "text/markdown", "a.md", {}))).toEqual([
      "markdown*",
      "portable-text",
      "text",
    ]);
    expect(
      ids(resolveEditors(editors, "text/markdown", "a.md", { markdown: "portable-text" })),
    ).toEqual(["portable-text*", "markdown", "text"]);
    expect(
      ids(
        resolveEditors(editors, "text/markdown", "a.md", {
          markdown: "portable-text",
          associations: "*.md=text",
        }),
      ),
    ).toEqual(["text*", "markdown", "portable-text"]);
    // An editor that is not there, or does not take the file, is passed over.
    expect(ids(resolveEditors(editors, "text/markdown", "a.md", { markdown: "nope" }))[0]).toBe(
      "markdown*",
    );
    expect(
      ids(resolveEditors(editors, "image/png", "a.png", { associations: "*.png=text" })),
    ).toEqual(["image*"]);
  });
});
