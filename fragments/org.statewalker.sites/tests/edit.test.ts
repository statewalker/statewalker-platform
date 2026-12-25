// The edits of a contents page: each changes its own lines alone, whatever else the text holds.

import { expect, test } from "vitest";
import { parseContents } from "../src/contents.js";
import { type Edit, edit, itemsOf, rowsOf } from "../src/edit.js";

const TEXT = `---
# what we read
sources:
  - src/**
  - "!**/drafts/**"
owner: alice
when-files-change: mark
---
# The works

Ask Dupont before a change.

- [Budget](budget.md): what was agreed
  - Payments: by month
    in two currencies
  - Fees
- [Planning](planning.md)

* [Permits](permits.md)

Written by hand.
`;
const id = (text: string, title: string) => itemsOf(text).find((x) => x.title === title)?.id ?? "";
function make(text: string, e: Edit, taken?: string[]): string {
  const r = edit(text, e, taken);
  if ("refused" in r) throw new Error(r.refused);
  return r.text;
}
const tree = (text: string) =>
  rowsOf(text).map((x) => `${"  ".repeat(x.depth)}${x.title}${x.file ? ` <${x.file}>` : ""}`);
/** The lines of `b` that are not in `a`, and those gone. */
const changed = (a: string, b: string) => [
  b.split("\n").filter((l) => !a.split("\n").includes(l)),
  a.split("\n").filter((l) => !b.split("\n").includes(l)),
];

test("a title and a description change their line alone; a page keeps its file", () => {
  const titled = make(TEXT, { do: "title", at: id(TEXT, "Budget"), title: "The [new]: budget" });
  expect(changed(TEXT, titled)).toEqual([
    ["- [The new – budget](budget.md): what was agreed"],
    ["- [Budget](budget.md): what was agreed"],
  ]);
  // a page's new title rewrites nothing
  const keys = (text: string) => parseContents(text).pages.map((p) => p.topics.map((t) => t.key));
  expect(keys(titled)).toEqual(keys(TEXT));
  const said = make(TEXT, { do: "describe", at: id(TEXT, "Permits"), description: "who\nasked" });
  expect(changed(TEXT, said)[0]).toEqual(["* [Permits](permits.md): who asked"]);
  const quiet = make(TEXT, { do: "describe", at: id(TEXT, "Budget"), description: " " });
  expect(changed(TEXT, quiet)[0]).toEqual(["- [Budget](budget.md)"]);
});

test("a topic is added after another, under one, or at the end", () => {
  const page = make(TEXT, { do: "add", at: id(TEXT, "Budget"), title: "Été 2026", page: true });
  expect(tree(page)).toEqual([
    "Budget <budget.md>",
    "  Payments",
    "  Fees",
    "Été 2026 <été-2026.md>",
    "Planning <planning.md>",
    "Permits <permits.md>",
  ]);
  const section = make(TEXT, {
    do: "add",
    at: id(TEXT, "Planning"),
    under: true,
    title: "Delays",
    page: false,
  });
  expect(tree(section).slice(3, 5)).toEqual(["Planning <planning.md>", "  Delays"]);
  // a name is taken by a page, or by a file nobody linked
  const last = make(TEXT, { do: "add", title: "Budget", page: true }, ["Budget-2.md"]);
  expect(tree(last).at(-1)).toBe("Budget <budget-3.md>");
  expect(last).toContain("\n\nWritten by hand.\n");
  const first = make("---\nsources: [a]\n---\n# New\n", { do: "add", title: "One", page: true });
  expect(first).toBe("---\nsources: [a]\n---\n# New\n\n- [One](one.md)\n");
});

test("a topic goes with what is under it, and the rest stays", () => {
  const less = make(TEXT, { do: "remove", at: id(TEXT, "Budget") });
  expect(tree(less)).toEqual(["Planning <planning.md>", "Permits <permits.md>"]);
  expect(less).toContain("Ask Dupont before a change.\n\n- [Planning]");
  const one = make(TEXT, { do: "remove", at: id(TEXT, "Payments") });
  expect(changed(TEXT, one)).toEqual([[], ["  - Payments: by month", "    in two currencies"]]);
});

test("moves: beside, under the one above, and out again", () => {
  const go = (text: string, title: string, to: "up" | "down" | "in" | "out") =>
    make(text, { do: "move", at: id(text, title), to });
  expect(tree(go(TEXT, "Budget", "down"))).toEqual([
    "Planning <planning.md>",
    "Budget <budget.md>",
    "  Payments",
    "  Fees",
    "Permits <permits.md>",
  ]);
  expect(go(go(TEXT, "Budget", "down"), "Budget", "up")).toBe(TEXT);
  expect(go(go(TEXT, "Permits", "up"), "Permits", "down")).toBe(TEXT);
  const under = go(TEXT, "Planning", "in");
  expect(tree(under).slice(0, 4)).toEqual([
    "Budget <budget.md>",
    "  Payments",
    "  Fees",
    "  Planning <planning.md>",
  ]);
  expect(go(under, "Planning", "out")).toBe(TEXT);
  // with what is under it
  const deep = go(go(TEXT, "Planning", "up"), "Budget", "in");
  expect(tree(deep)).toEqual([
    "Planning <planning.md>",
    "  Budget <budget.md>",
    "    Payments",
    "    Fees",
    "Permits <permits.md>",
  ]);
  expect(deep).toContain("    - Payments: by month\n      in two currencies\n");
});

test("what cannot be done is refused, and says why", () => {
  const no = (e: Edit, text = TEXT) => edit(text, e);
  expect(no({ do: "title", at: id(TEXT, "Fees"), title: " [] " })).toEqual({ refused: "title" });
  expect(no({ do: "move", at: id(TEXT, "Budget"), to: "up" })).toEqual({ refused: "edge" });
  expect(no({ do: "move", at: id(TEXT, "Budget"), to: "in" })).toEqual({ refused: "edge" });
  expect(no({ do: "move", at: id(TEXT, "Fees"), to: "out" })).toEqual({ refused: "section" });
  expect(no({ do: "add", title: "Lost", page: false })).toEqual({ refused: "section" });
  expect(no({ do: "sources", sources: [" "] })).toEqual({ refused: "sources" });
  // its line says something else since
  const later = TEXT.replace("Fees", "Costs");
  expect(no({ do: "remove", at: id(TEXT, "Fees") }, later)).toEqual({ refused: "changed" });
  // it only moved: found again
  const moved = TEXT.replace("Ask Dupont", "Hello.\n\nAsk Dupont");
  expect(tree(make(moved, { do: "remove", at: id(TEXT, "Fees") }))).not.toContain("  Fees");
});

test("the properties an edit is not about stay as they were", () => {
  const sources = make(TEXT, { do: "sources", sources: ["a b/**", "!x"] });
  expect(sources.split("---")[1]).toBe(
    '\n# what we read\nsources:\n  - "a b/**"\n  - "!x"\nowner: alice\nwhen-files-change: mark\n',
  );
  const when = make(TEXT, { do: "when", change: "rewrite" });
  expect(changed(TEXT, when)).toEqual([
    ["when-files-change: rewrite"],
    ["when-files-change: mark"],
  ]);
  expect(parseContents(make("# X\n", { do: "sources", sources: ["a"] }))).toMatchObject({
    title: "X",
    sources: ["a"],
  });
  const windows = TEXT.replaceAll("\n", "\r\n");
  expect(make(windows, { do: "remove", at: id(windows, "Planning") })).toBe(
    make(TEXT, { do: "remove", at: id(TEXT, "Planning") }).replaceAll("\n", "\r\n"),
  );
});

test("topics whose lines say the same are never taken for one another", () => {
  const text = "- [A](a.md)\n  - Summary\n- [B](b.md)\n  - Summary\n- [C](c.md)\n  - Summary\n";
  const [, a, , b, , c] = itemsOf(text).map((x) => x.id) as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  expect(new Set([a, b, c]).size).toBe(3);
  const renamed = make(text, { do: "title", at: a, title: "Overview" });
  expect(tree(make(renamed, { do: "remove", at: b }))).toEqual([
    "A <a.md>",
    "  Overview",
    "B <b.md>",
    "C <c.md>",
    "  Summary",
  ]);
  // the last one left is named by its line alone: an older name is refused
  const one = make(renamed, { do: "remove", at: b });
  expect(edit(one, { do: "remove", at: b })).toEqual({ refused: "changed" });
  // equal in all: which one is meant cannot be told once one is gone
  const twins = "- [A](a.md)\n  - Same\n  - Same\n  - Same\n";
  const [, first, second] = itemsOf(twins).map((x) => x.id) as [string, string, string];
  const less = make(twins, { do: "remove", at: first });
  expect(edit(less, { do: "remove", at: second })).toEqual({ refused: "changed" });
});

test("siblings at different depths stay siblings", () => {
  const text = "- [A](a.md)\n    - B\n      - Under B\n  - C\n- [D](d.md)\n";
  const up = make(text, { do: "move", at: id(text, "C"), to: "up" });
  expect(tree(up)).toEqual(["A <a.md>", "  C", "  B", "    Under B", "D <d.md>"]);
  expect(make(up, { do: "move", at: id(up, "C"), to: "down" })).toBe(text);
  const added = make(text, { do: "add", at: id(text, "A"), under: true, title: "N", page: false });
  expect(tree(added)).toEqual(["A <a.md>", "  B", "    Under B", "  C", "  N", "D <d.md>"]);
  const inside = make(text, { do: "move", at: id(text, "D"), to: "in" });
  expect(tree(inside)).toEqual(["A <a.md>", "  B", "    Under B", "  C", "  D <d.md>"]);
});

test("comments among the properties stay", () => {
  const text = `---
sources:
  # the contracts
  - src/**
  # nobody reads these
  - '!old/**'

# who owns this page
owner: alice
when-files-change: mark
# mark because legal reviews
lang: fr
---
# X
`;
  expect(changed(text, make(text, { do: "when", change: "rewrite" }))).toEqual([
    ["when-files-change: rewrite"],
    ["when-files-change: mark"],
  ]);
  const next = make(text, { do: "sources", sources: ["src/**", "Dupont, Martin/**"] });
  expect(changed(text, next)).toEqual([['  - "Dupont, Martin/**"'], ["  - '!old/**'"]]);
  expect(parseContents(next).sources).toEqual(["src/**", "Dupont, Martin/**"]);
  const inline = "---\nsources: [a, b]\nowner: x\n---\n# X\n";
  expect(make(inline, { do: "sources", sources: ["b"] })).toBe(
    '---\nsources:\n  - "b"\nowner: x\n---\n# X\n',
  );
});

test("any chain of edits leaves the text around the tree alone", () => {
  let seed = 7;
  const pick = (n: number) => {
    seed = (seed * 16807) % 2147483647;
    return seed % n;
  };
  for (let run = 0; run < 60; run++) {
    let text = TEXT;
    for (let step = 0; step < 12; step++) {
      const items = itemsOf(text);
      const at = items[pick(items.length || 1)]?.id;
      const e: Edit =
        at === undefined || pick(4) === 0
          ? {
              do: "add",
              ...(at && { at, under: pick(2) === 0 }),
              title: `T${run}-${step}`,
              page: true,
            }
          : pick(8) === 0
            ? { do: "remove", at }
            : { do: "move", at, to: (["up", "down", "in", "out"] as const)[pick(4)] as "up" };
      const r = edit(text, e);
      if ("refused" in r) continue;
      if (e.do === "move")
        // nothing is lost or made
        expect(
          itemsOf(r.text)
            .map((x) => x.title)
            .sort(),
        ).toEqual(items.map((x) => x.title).sort());
      text = r.text;
      expect(text.startsWith(TEXT.slice(0, TEXT.indexOf("- [Budget]")).trimEnd())).toBe(true);
      // the last topic gone, a new one goes to the end of the page
      expect(text.split("\n").filter((l) => l === "Written by hand.")).toHaveLength(1);
    }
    expect(parseContents(text).problems.filter((p) => p.problem === "same-file")).toEqual([]);
  }
});
