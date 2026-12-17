// The wiki's index as pure functions (statewalker/statewalker-platform#313; wiki.core's sections,
// full-text search and citations): a document's sections, a stable hash, the ranking of sections
// for a query (BM25 over title and text), the snippet, and the citation form `[[/path#section]]`.

import { describe, expect, test } from "vitest";
import {
  citation,
  hashOf,
  indexable,
  parseCitations,
  rank,
  sectionsOf,
  snippetOf,
  tokens,
} from "../src/index-core.js";

describe("sectionsOf", () => {
  test("splits Markdown at its headings, with 1-based line ranges and unique keys", () => {
    const md = [
      "Intro text.", // 1
      "", // 2
      "# Setup", // 3
      "Install it.", // 4
      "```sh", // 5
      "# not a heading", // 6
      "```", // 7
      "## Setup", // 8
      "Again.", // 9
      "# Use it!", // 10
      "Run it.", // 11
    ].join("\n");
    const sections = sectionsOf("guide/intro.md", md);
    expect(sections.map((s) => [s.key, s.title, s.startLine, s.endLine])).toEqual([
      ["", "intro.md", 1, 2],
      ["setup", "Setup", 3, 7],
      ["setup-2", "Setup", 8, 9],
      ["use-it", "Use it!", 10, 11],
    ]);
    expect(sections[1]?.text).toContain("# not a heading");
    // a section's text is its body: its title is apart
    expect(sections[1]?.text.startsWith("Install it.")).toBe(true);
    expect(sections[3]?.text).toBe("Run it.");
  });

  test("drops an empty preamble; a heading with no text is still a section", () => {
    const sections = sectionsOf("a.md", "\n# Only\n");
    expect(sections.map((s) => s.key)).toEqual(["only"]);
  });

  test("splits plain text into paragraph chunks", () => {
    const long = Array.from({ length: 30 }, (_, i) => `Paragraph ${i} ${"word ".repeat(20)}`);
    const sections = sectionsOf("notes.txt", long.join("\n\n"));
    expect(sections.length).toBeGreaterThan(1);
    expect(sections[0]).toMatchObject({ key: "p1", title: "notes.txt", startLine: 1 });
    expect(sections.every((s) => s.text.length <= 1600)).toBe(true);
    expect(sections.at(-1)?.endLine).toBe(59);
  });
});

test("indexable: Markdown and text files, not dot paths", () => {
  expect(indexable("a/b.md")).toBe(true);
  expect(indexable("b.MARKDOWN")).toBe(true);
  expect(indexable("c.txt")).toBe(true);
  expect(indexable("d.pdf")).toBe(false);
  expect(indexable(".project/x.md")).toBe(false);
});

test("hashOf is stable and tells texts apart", () => {
  expect(hashOf("abc")).toBe(hashOf("abc"));
  expect(hashOf("abc")).not.toBe(hashOf("abd"));
});

test("tokens: lower case words and numbers of any script, no stop words", () => {
  expect(tokens("The Vector-Index of Ünïcode and 2026 данные")).toEqual([
    "vector",
    "index",
    "ünïcode",
    "2026",
    "данные",
  ]);
});

describe("rank", () => {
  const docs = [
    {
      uri: "resource://notes/guide/setup.md",
      path: "setup.md",
      sections: sectionsOf(
        "setup.md",
        "# Install\nRun the installer, then restart.\n# Vector index\nThe vector index persists embeddings to disk.",
      ),
    },
    {
      uri: "resource://notes/guide/faq.txt",
      path: "faq.txt",
      sections: sectionsOf("faq.txt", "Why is the sky blue?\n\nBecause of Rayleigh scattering."),
    },
  ];

  test("finds the sections that match best, titles weighing more", () => {
    const hits = rank(docs, "vector index persistence", 5);
    expect(hits[0]).toMatchObject({ path: "setup.md", key: "vector-index", title: "Vector index" });
    expect(hits[0]?.score).toBeGreaterThan(0);
    expect(rank(docs, "rayleigh", 5).map((h) => h.path)).toEqual(["faq.txt"]);
  });

  test("nothing for no matching word, at most the limit", () => {
    expect(rank(docs, "kubernetes", 5)).toEqual([]);
    expect(rank(docs, "the", 5)).toEqual([]);
    expect(rank(docs, "install restart vector sky", 2)).toHaveLength(2);
  });
});

test("snippetOf: the text around the first word found, at most `size` characters", () => {
  const text = `${"lorem ".repeat(60)}the vector index persists ${"ipsum ".repeat(60)}`;
  const s = snippetOf(text, ["vector"], 80);
  expect(s).toContain("vector index");
  expect(s.length).toBeLessThanOrEqual(82); // with the ellipses
  expect(snippetOf("short text", ["none"], 80)).toBe("short text");
});

test("citations: written as [[/path#section]] and read back", () => {
  expect(citation("guide/setup.md", "install")).toBe("[[/guide/setup.md#install]]");
  expect(citation("faq.txt", "")).toBe("[[/faq.txt]]");
  expect(parseCitations("See [[/guide/setup.md#install]] and [[/faq.txt]], not [[x]].")).toEqual([
    { path: "guide/setup.md", key: "install" },
    { path: "faq.txt", key: "" },
  ]);
});
