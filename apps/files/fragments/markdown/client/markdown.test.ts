import { describe, expect, it } from "vitest";
import { headingAt, parseOutline } from "./outline.js";
import { createRenderer, resolveTarget } from "./render.js";

describe("parseOutline", () => {
  it("lists ATX and setext headings with their lines", () => {
    const text =
      "# Welcome\n\nIntro\n\n## Getting *started*\n\nTitle\n-----\n\n### [Files](x.md) ##\n";
    expect(parseOutline(text)).toEqual([
      { level: 1, text: "Welcome", line: 0 },
      { level: 2, text: "Getting started", line: 4 },
      { level: 2, text: "Title", line: 6 },
      { level: 3, text: "Files", line: 9 },
    ]);
  });

  it("skips fenced code and list items", () => {
    const text = "```md\n# not a heading\n```\n~~~\n## nor this\n~~~\n- item\n---\n#tag\n# Real\n";
    expect(parseOutline(text)).toEqual([{ level: 1, text: "Real", line: 9 }]);
  });

  it("finds the heading a line is under", () => {
    const items = parseOutline("intro\n# A\ntext\n## B\n");
    expect(headingAt(items, 0)).toBe(-1);
    expect(headingAt(items, 2)).toBe(0);
    expect(headingAt(items, 3)).toBe(1);
  });
});

describe("resolveTarget", () => {
  const base = "file:///browser/docs/cheatsheet.md";
  it("keeps web links and anchors", () => {
    expect(resolveTarget("https://example.com", base)).toEqual({
      kind: "external",
      href: "https://example.com",
    });
    expect(resolveTarget("#files", base)).toEqual({ kind: "anchor", href: "#files" });
  });
  it("resolves relative paths against the document", () => {
    expect(resolveTarget("../welcome.md#top", base)).toEqual({
      kind: "file",
      uri: "file:///browser/welcome.md",
    });
    expect(resolveTarget("img/a b.png", base)).toEqual({
      kind: "file",
      uri: "file:///browser/docs/img/a%20b.png",
    });
  });
  it("refuses other schemes", () => {
    expect(resolveTarget("javascript:alert(1)", base)).toEqual({ kind: "unsafe" });
    expect(resolveTarget(" JavaScript:alert(1)", base)).toEqual({ kind: "unsafe" });
    expect(resolveTarget("data:text/html,x", base)).toEqual({ kind: "unsafe" });
    expect(resolveTarget("x.md", undefined)).toEqual({ kind: "unsafe" });
  });
});

describe("createRenderer", () => {
  const render = createRenderer("file:///browser/welcome.md");
  it("renders Markdown", () => {
    const html = render("# Hi\n\nSome *text* and `code`.\n");
    expect(html).toContain("<h1>Hi</h1>");
    expect(html).toContain("<em>text</em>");
    expect(html).toContain("<code>code</code>");
  });
  it("shows raw HTML as text", () => {
    const html = render(
      '<script>alert(1)</script>\n\nInline <img src=x onerror="alert(1)"> here\n',
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;");
  });
  it("neutralises unsafe links and marks file links", () => {
    const html = render(
      "[a](javascript:alert(1)) [b](notes/ideas.md) [c](https://x.org) ![i](media/logo.svg)",
    );
    expect(html).not.toContain("javascript:");
    expect(html).toContain('data-file-uri="file:///browser/notes/ideas.md"');
    expect(html).toContain('target="_blank" rel="noopener noreferrer"');
    expect(html).toContain('data-file-src="file:///browser/media/logo.svg"');
  });
  it("escapes attribute values", () => {
    const html = render('[x](https://a.org/"onmouseover="y "t\\"q")');
    expect(html).not.toContain('"onmouseover="');
  });
});
