// The page's component registry: webrun-views-react's basic components, the platform's own types
// (the workbench chrome, the files components, the settings dialog), and the components a
// fragment's client half defines.

import { createRegistry } from "@statewalker/webrun-views-react";
import { describe, expect, it } from "vitest";
import { pageRegistry } from "../src/index.js";

const context = { run: async () => undefined, content: {} } as never;

describe("pageRegistry", () => {
  it("draws the basic types and the platform's own", () => {
    const types = pageRegistry(context).registry.types();
    for (const t of ["Text", "Column", "Button", "TextField", "Heading", "Workbench", "Toolbar"])
      expect(types).toContain(t);
    for (const t of ["FilePanel", "FilesTree", "MountsTable", "SettingsDialog"])
      expect(types).toContain(t);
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
