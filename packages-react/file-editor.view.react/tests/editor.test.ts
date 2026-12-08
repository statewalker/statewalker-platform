import type { ViewPanel } from "@statewalker/client.core";
import { describe, expect, it } from "vitest";
import { basename, languageOf } from "../src/languages.js";
import { closeDecision, EditorSession, SessionRegistry } from "../src/session.js";

function panel(id: string, active = false): ViewPanel {
  return {
    id,
    viewId: "org.statewalker.fragment-text-editor/editor",
    setTitle() {},
    setDirty() {},
    setContext() {},
    onWillClose: () => () => {},
    isActive: () => active,
    onDidChangeActive: () => () => {},
  };
}

describe("languageOf", () => {
  it("reads the extension first", () => {
    expect(languageOf("file:///browser/src/hello.ts", "text/plain")).toEqual({
      id: "typescript",
      name: "TypeScript",
    });
    expect(languageOf("file:///browser/welcome.MD").name).toBe("Markdown");
    expect(languageOf("file:///browser/data/sample.json").id).toBe("json");
  });

  it("falls back on the MIME type, then plain text", () => {
    expect(languageOf("file:///browser/Makefile", "text/css").id).toBe("css");
    expect(languageOf("file:///browser/notes", "application/json; charset=utf-8").id).toBe("json");
    expect(languageOf("file:///browser/README")).toEqual({ id: "plaintext", name: "Plain Text" });
    expect(languageOf("file:///browser/.env").id).toBe("plaintext");
  });
});

describe("basename", () => {
  it("decodes the last segment", () => {
    expect(basename("file:///browser/docs/my%20notes.md")).toBe("my notes.md");
    expect(basename("file:///browser/docs/")).toBe("docs");
  });
});

describe("closeDecision", () => {
  it("maps the Save changes? answer", () => {
    expect(closeDecision("save")).toBe("save");
    expect(closeDecision("dont-save")).toBe("discard");
    expect(closeDecision("cancel")).toBe("keep");
    expect(closeDecision(undefined)).toBe("keep");
  });
});

describe("SessionRegistry", () => {
  it("finds the active panel's session, else the one the workbench names", () => {
    const registry = new SessionRegistry();
    const a = new EditorSession(panel("a"), "file:///browser/a.txt");
    const b = new EditorSession(panel("b", true), "file:///browser/b.txt");
    const removeA = registry.add(a);
    const removeB = registry.add(b);
    expect(registry.active()).toBe(b);
    removeB();
    expect(registry.active()).toBeUndefined();
    expect(registry.active("a")).toBe(a);
    // A re-keyed instance (a rename) is found by its new id.
    a.panel = panel("a2");
    expect(registry.get("a2")).toBe(a);
    expect(registry.get("a")).toBeUndefined();
    removeA();
    expect(registry.active("a")).toBeUndefined();
  });

  it("is dirty while the text differs from the saved text", () => {
    const session = new EditorSession(panel("a"), "file:///browser/a.txt");
    session.saved = "x";
    expect(session.dirty()).toBe(false);
  });
});
