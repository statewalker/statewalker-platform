// The page's component registry: webrun-views-react's basic components, the platform's own types
// (the workbench chrome and its settings dialog), and the components a fragment's client half
// defines or registers; no fragment's views of its own (statewalker/statewalker-root#836).

import { createRegistry } from "@statewalker/webrun-views-react";
import { describe, expect, it } from "vitest";
import { pageRegistry } from "../../src/index.js";

const context = { run: async () => undefined, content: {} } as never;

describe("pageRegistry", () => {
  it("draws the basic types and the platform's own", () => {
    const types = pageRegistry(context).registry.types();
    for (const t of ["Text", "Column", "Button", "TextField", "Heading", "Workbench", "Toolbar"])
      expect(types).toContain(t);
    expect(types).toContain("SettingsDialog");
    for (const t of ["FilePanel", "FilesTree", "MountsTable"]) expect(types).not.toContain(t);
  });

  it("registers a React component a client half gives, and what it says of its surfaces", async () => {
    const page = pageRegistry(context);
    const Tree = () => null;
    page.component?.("FilesTree", Tree);
    expect(page.registry.get("FilesTree")).toBe(Tree);
    page.surface?.({
      match: "explorer",
      title: ["panel.explorer", "Explorer"],
      zone: "side",
      home: true,
    });
    page.pageItems?.("file", [{ label: ["menu.x", "X"], run() {} }]);
    const { pageItems, pageSurfaces } = await import("../../src/shell/surfaces.js");
    expect(pageSurfaces.home()).toBe("explorer");
    expect(pageSurfaces.title("explorer", undefined, (_k, english) => english)).toBe("Explorer");
    expect(pageItems.all().file?.map((i) => i.label[1])).toEqual(["X"]);
  });

  it("adds a component a client half defines", () => {
    const page = pageRegistry(context);
    page.define("PdfViewer", () => ({ update() {}, dispose() {} }) as never, ["uri"]);
    expect(page.registry.types()).toContain("PdfViewer");
  });

  it("draws A2UI's Button and TextField with webrun-views-react's own, not copies", () => {
    const page = pageRegistry(context).registry;
    const library = createRegistry();
    for (const t of ["Button", "TextField"]) expect(page.get(t), t).toBe(library.get(t));
  });
});
