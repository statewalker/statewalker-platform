// What needs no model: the contents page, the masks, the search, the checks by code, and a page as
// it is saved and read again.

import { chosen } from "@statewalker/core.sdk/access";
import { expect, test } from "vitest";
import { linkTo } from "../src/addresses.js";
import { fileFor, isContents, parseContents, writeContents } from "../src/contents.js";
import { emptyCoverage, takeTicks } from "../src/coverage.js";
import { headsOf } from "../src/heads.js";
import {
  blockHashes,
  escaped,
  type Fact,
  type Kept,
  keptBlocks,
  quoteOf,
  renderPage,
} from "../src/page.js";
import { claimOf, codeCheck, noteOf } from "../src/verify.js";
import { alike, Finder, hashOf, holds, numbersIn, unknownNumbers } from "../src/words.js";

const CONTENTS = `---
sources:
  - clients/dupont/**
  - contracts/2026-*.pdf
  - "!**/drafts/**"
when-files-change: mark
---
# Dupont renovation

- [Overview](overview.md)
- [Budget](budget.md): what was agreed, and why they differ
  - Agreed amounts: from the signed contracts only
  - [Changes to the budget](budget-changes.md)
    - Approved
    - Refused: with who refused, and when
- Loose
- [Outside](../x.md)
- [Again](Budget.md)
`;

test("the contents page says where to look, and is a tree of pages and their sections", () => {
  const c = parseContents(CONTENTS);
  expect(isContents(CONTENTS)).toBe(true);
  expect(isContents("# Notes\n- a")).toBe(false);
  expect(c).toMatchObject({
    title: "Dupont renovation",
    sources: ["clients/dupont/**", "contracts/2026-*.pdf", "!**/drafts/**"],
    onChange: "mark",
  });
  expect(c.pages.map((p) => [p.file, p.topics.map((t) => `${t.depth} ${t.title}`)])).toEqual([
    ["overview.md", ["0 Overview"]],
    ["budget.md", ["0 Budget", "1 Agreed amounts"]],
    ["budget-changes.md", ["0 Changes to the budget", "1 Approved", "1 Refused"]],
  ]);
  expect(c.pages[2]?.topics[2]).toMatchObject({
    description: "with who refused, and when",
    context: ["Budget: what was agreed, and why they differ", "Changes to the budget"],
  });
  expect(c.problems.map((p) => [p.problem, p.text])).toEqual([
    ["no-page", "Loose"],
    ["bad-file", "Outside"],
    ["same-file", "Again"],
  ]);
});

test("a page's new title changes no topic; a new description changes its own and those below", () => {
  const keys = (text: string) => parseContents(text).pages.map((p) => p.topics.map((t) => t.key));
  const before = keys(CONTENTS);
  expect(keys(CONTENTS.replace("[Budget]", "[Money]"))).toEqual(before);
  const after = keys(CONTENTS.replace("why they differ", "what is left"));
  expect(after[0]).toEqual(before[0]);
  for (const page of [1, 2])
    for (const [i, key] of (after[page] ?? []).entries()) expect(key).not.toBe(before[page]?.[i]);
});

test("a proposal becomes a contents page that reads back the same", () => {
  const text = writeContents(
    "Dupont: [all]",
    ["clients/**"],
    [
      { title: "Budget: agreed", description: "what was\nagreed", sections: [{ title: "Totals" }] },
      { title: "Budget agreed" },
    ],
  );
  const c = parseContents(text);
  expect(c.problems).toEqual([]);
  expect(c.sources).toEqual(["clients/**"]);
  expect(c.pages.map((p) => [p.file, p.title])).toEqual([
    ["budget-agreed.md", "Budget – agreed"],
    ["budget-agreed-2.md", "Budget agreed"],
  ]);
  expect(fileFor("Contents", new Set())).toBe("contents-2.md");
  expect(fileFor("Größe & Preis", new Set())).toBe("größe-preis.md");
});

test("masks take files and folders, and leave out", () => {
  const sources = ["clients/dupont/**", "contracts/2026-*.pdf", "notes", "!**/drafts/**"];
  const taken = [
    "clients/dupont/offer.md",
    "clients/dupont/deep/er/x.pdf",
    "contracts/2026-03.pdf",
    "notes/a.md",
  ];
  const left = [
    "clients/other/offer.md",
    "contracts/2025-03.pdf",
    "contracts/old/2026-03.pdf",
    "clients/dupont/drafts/x.md",
    "notes.md",
  ];
  for (const path of taken) expect(chosen(sources, path), path).toBe(true);
  for (const path of left) expect(chosen(sources, path), path).toBe(false);
  expect(chosen(["!a"], "b")).toBe(false);
  expect(chosen(["**/*.md"], "a.md")).toBe(true);
  // many stars take no longer
  const at = Date.now();
  expect(chosen([`${"*a".repeat(200)}b`], "a".repeat(5000))).toBe(false);
  expect(chosen([`${"**/a/".repeat(100)}c`], `${"a/".repeat(5000)}b`)).toBe(false);
  expect(Date.now() - at).toBeLessThan(1000);
});

test("words and numbers are found however they are written", () => {
  expect(holds("The **total** is\n12\u00a0500 € “net”.", 'total is 12 500 € "net"')).toBe(true);
  expect(holds("The total", "")).toBe(false);
  const known = numbersIn("1.250,50 € on 2026-03-03, version 2.1.4, 14 000 or 0.5");
  for (const same of ["1,250.50", "1250.5", "3", "2026", "14,000", "0,5", "2.1.4"])
    expect(unknownNumbers(`about ${same} there`, known), same).toEqual([]);
  expect(unknownNumbers("1,251 and 5", known)).toEqual(["1,251", "5"]);
});

test("sentences are alike with nearly the same words, and the same numbers", () => {
  const said = "An alarm wakes the runtime when its next job is due.";
  expect(alike(said, "When its next job is due, an alarm wakes the runtime again.")).toBe(true);
  expect(alike(said, "A page opens the runtime when its owner signs in.")).toBe(false);
  expect(alike("It takes 200 files at a time.", "It takes 300 files at a time.")).toBe(false);
});

test("the search puts first what speaks most of the topic, in any form of its words", () => {
  const texts = [
    "The budget of the house",
    "Budgets and costs: the budget grew",
    "A garden",
    "Été",
  ];
  const finder = new Finder(texts, (t) => t);
  expect(finder.find("changed budgets", 5).map((f) => f.item)).toEqual([texts[1], texts[0]]);
  expect(finder.find("ete", 5)[0]?.item).toBe("Été");
  expect(finder.find("nothing here", 5)).toEqual([]);
});

const fact = (id: string, quote: string, path = "a/offer.md"): Fact => ({
  id,
  statement: quote,
  quote,
  path,
  section: "s",
  place: { startLine: 3, endLine: 5 },
});

test("code refuses a statement with no source, a wrong one, another number or a wrong total", () => {
  const facts = new Map(
    [
      fact("a", "The offer is 12,000 €."),
      fact("b", "Extras cost 2 500 €."),
      fact("c", "Gone."),
    ].map((f) => [f.id, f]),
  );
  const check = (text: string, ids: string[], computed?: object) =>
    codeCheck(
      { text, facts: ids, ...(computed && { computed }) } as never,
      facts,
      (f) => f.id !== "c",
    );
  expect(check("The offer is 12 000 €.", ["a"])).toBeUndefined();
  expect(check("The offer is good.", [])).toContain("no source");
  expect(check("The offer is good.", ["a", "x"])).toContain("does not exist");
  expect(check("It is gone.", ["c"])).toContain("does not hold");
  expect(check("The offer is 13,000 €.", ["a"])).toContain("13,000");
  const total = (result: string, of = ["12,000", "2,500"], op = "sum") => ({ op, of, result });
  expect(check("In all 14,500 €.", ["a", "b"])).toContain("14,500");
  expect(check("In all 14,500 €.", ["a", "b"], total("14,500"))).toBeUndefined();
  expect(check("In all 15,000 €.", ["a", "b"], total("15,000"))).toContain("14500");
  expect(check("In all 14,600 €.", ["a", "b"], total("14,600", ["12,000", "2,600"]))).toContain(
    "2,600",
  );
  expect(
    check("9,500 € less.", ["a", "b"], total("9,500", undefined, "difference")),
  ).toBeUndefined();
  expect(check("There are 2 costs.", ["a", "b"], total("2", [], "count"))).toBeUndefined();
  expect(check("There are 3 costs.", ["a", "b"], total("3", [], "count"))).toContain("(2)");
  expect(noteOf({ text: "It was agreed by Anna Roth.", facts: ["a"] }, facts)).toContain(
    "Anna, Roth",
  );
});

const texts = {
  sources: "Sources",
  nothing: "Nothing found in the sources",
  data: (file: string) => `Data: ${file}`,
  modules: "Imports",
  also: (p: string) => `See also: ${p}`,
  flow: (sources: string) => sources,
  place: ({ startLine, endLine }: { startLine?: number; endLine?: number }) =>
    `lines ${startLine}–${endLine}`,
};

test("a page links each statement to the exact words, and reads as text whatever the model wrote", () => {
  const page = parseContents(CONTENTS).pages[1] as never as Parameters<
    typeof renderPage
  >[0]["page"];
  const [top, agreed] = page.topics;
  const facts = new Map([["a", fact("a", 'The "offer" is 12', "clients/dupont/my offer (1).md")]]);
  const say = (text: string) => [[{ text, facts: ["a"] }]];
  const render = (first: string, kept: Kept[] = []) =>
    renderPage({
      page,
      folder: "dupont-site",
      written: new Map([[top?.key ?? "", say(first)]]),
      facts,
      kept,
      texts,
    });
  const text = render("![x](http://evil.example/?q=1) <b>12</b>");
  expect(text).toContain("# Budget\n\n!\\[x\\](http://evil.example/?q=1) \\<b\\>12");
  expect(text).toContain('[1](../clients/dupont/my%20offer%20%281%29.md "The \\"offer\\" is 12")');
  expect(text).toContain("## Agreed amounts\n\n*Nothing found in the sources*");
  expect(text).toContain("clients/dupont/my offer (1).md, lines 3–5](");
  expect(agreed?.title).toBe("Agreed amounts");
  // a person adds a paragraph: it is theirs, and stays under its heading
  const saved = blockHashes(text, "Sources");
  expect(keptBlocks(text, saved, "Sources")).toEqual([]);
  const edited = text.replace("## Sources", "Mine,\non two lines.\n\n## Sources");
  const kept = keptBlocks(edited, saved, "Sources");
  expect(kept).toEqual([{ heading: "Agreed amounts", text: "Mine,\non two lines." }]);
  const again = render("New text", kept);
  expect(again).toContain("## Agreed amounts\n\nMine,\non two lines.\n\n## Sources");
  // headings of their own, properties, and what is written after or in the list of sources
  const list = text.slice(text.indexOf("1. ["));
  const mine = `---\ntags: [x]\n---\n${text
    .replace("## Agreed", "## Open questions\n\nWho signs?\n\n## Agreed")
    .replace(
      list,
      `${list.trim()}\n2. My ledger, box 4.\n\nCall the bank.\n\n### Later\n\n\`\`\`\nopen\n`,
    )}`;
  const all = keptBlocks(mine, saved, "Sources");
  expect(all.map((k) => [k.at ?? k.heading, k.text])).toEqual([
    ["top", "---\ntags: [x]\n---"],
    ["", "## Open questions"],
    ["", "Who signs?"],
    ["end", "2. My ledger, box 4."],
    ["end", "Call the bank."],
    ["end", "### Later"],
    ["end", "```\nopen\n```"],
  ]);
  const whole = render("New text", all);
  expect(whole).toMatch(/^---\ntags: \[x\]\n---\n\n# Budget\n\nNew text/);
  expect(whole).toContain("## Open questions\n\nWho signs?\n\n## Agreed amounts");
  expect(whole).toMatch(
    /2\. My ledger, box 4\.\n\nCall the bank\.\n\n### Later\n\n```\nopen\n```\n$/,
  );
  // code within a line opens no fence
  const inline = text.replace("## Agreed", "```note```\n\n## Agreed");
  expect(keptBlocks(inline, saved, "Sources")).toEqual([{ heading: "", text: "```note```" }]);
  // and once more: nothing is doubled, nothing is lost
  const next = blockHashes(render("New text"), "Sources");
  expect(keptBlocks(whole, next, "Sources")).toEqual(all);
  expect(escaped("1. a\n# b")).toBe("1\\. a # b");
  expect(escaped("- a & b &lt;")).toBe("\\- a & b \\&lt;");
  // names of code are shown as code, and nothing within them is read as Markdown
  expect(escaped("Run `a_b *c*` in <b>, not ``d`` or `e")).toBe(
    "Run `a_b *c*` in \\<b\\>, not \\`\\`d\\`\\` or \\`e",
  );
  expect(escaped("`#`")).toBe("`#`");
  // a bare address may take in the backquote after it: no image after one is live
  const image = "See https://e.x` ![a](https://evil.example/p.png)`.";
  expect(escaped(image)).toBe("See https://e.x !\\[a\\](https://evil.example/p.png).");
  expect(escaped("See www.e.x` now`.")).toBe("See www.e.x now.");
  // what could be HTML is text, without the marks of code; the names after it are still names
  expect(escaped("as `<user>/<name>`, run by `hub.ts` or `x[1]`")).toBe(
    "as \\<user\\>/\\<name\\>, run by `hub.ts` or x\\[1\\]",
  );
  expect(escaped("` - <x>` y")).toBe("\\- \\<x\\> y");
  // and what stood on both sides of such a mark begins no expression
  const dollar = "$";
  expect(escaped(`\`<a>${dollar}\`{b}, \`<x>${dollar}{y}\`, \`${dollar}{z}\``)).toBe(
    "\\<a\\>$&#123;b}, \\<x\\>$&#123;y}, $&#123;z}",
  );
  // nor does a backquote in a source's words reach out of the title it stands in
  facts.set("a", fact("a", "foo ` ![a](https://evil.example/p.png) bar", "a.txt"));
  expect(render("Text")).toContain('"foo !\\[a\\](https://evil.example/p.png) bar")');
  const quote = "## The **`a_b`** [guide](g.md) *starts* at 2 * 3 * 4, my_own_name";
  expect(quoteOf({ path: "a.md", quote })).toBe("The `a_b` guide starts at 2 * 3 * 4, my_own_name");
  expect(quoteOf({ path: "a.txt", quote })).toBe(quote);
  facts.set("a", fact("a", quote, "a.md"));
  expect(render("Text")).toContain('"The a_b guide starts at 2 * 3 * 4, my_own_name")');
  expect(render("Text")).toContain("“The `a_b` guide starts at 2 \\* 3");
  expect(linkTo("", "a#b/c.md")).toBe("a%23b/c.md");
  expect(hashOf("a")).not.toBe(hashOf("b"));
});

test("how a document begins and the headings above some words are theirs", () => {
  const piece = (section: string, text: string, part = 0) => ({
    ...{ section, part, text, title: "", place: {} },
  });
  const pieces = [
    piece("top", "---\nOffer of 3 May, for Claire\nmore"),
    piece("a", "# Offers"),
    piece("b", "## Slate\n\nx"),
    piece("b", "# no heading: the section goes on", 1),
    piece("c", "### Terms"),
    piece("d", "## Zinc\n\ny"),
  ];
  const opening =
    "Offer of 3 May, for Claire / more / Offers / Slate / x / no heading: the section goes on / Terms / Zinc / y";
  expect(headsOf(pieces, "c")).toEqual([opening, "Offers", "Slate", "Terms"]);
  expect(headsOf(pieces, "d")).toEqual([opening, "Offers", "Zinc"]);
  expect(headsOf(pieces, "gone")).toEqual([]);
  const table = [{ ...piece("s", "| QuickRoof | 2026 |\n| a | b |"), place: { sheet: "Offer" } }];
  expect(headsOf(table, "s")).toEqual(["QuickRoof 2026 / a b", "Offer"]);
  // no half of a number at its end
  const [long = ""] = headsOf([piece("s", "a 1234".repeat(99).replaceAll("a", " a"))], "s");
  expect(long.length).toBeLessThanOrEqual(400);
  expect(long).toMatch(/ 1234$|a$/);
  const [chinese = ""] = headsOf([piece("s", "屋顶合同".repeat(200))], "s");
  expect(chinese).toHaveLength(400);
  // a title alone tells little: the opening goes on below the next heading, not into another sheet
  const contract = [
    piece("a", "# Contract"),
    piece("b", "## Parties\n\nSigned between Claire and Oakfield Builders (the contractor)."),
    { ...piece("c", "```ts\nx\n```"), code: true },
    piece("d", "## Guarantee\n\nThe contractor repairs defects."),
  ];
  expect(headsOf(contract, "d")).toEqual([
    "Contract / Parties / Signed between Claire and Oakfield Builders (the contractor).",
    "Contract",
    "Guarantee",
  ]);
  const sheets = ["One", "Two"].map((sheet) => ({
    ...piece(sheet, `| ${sheet}1 |`),
    place: { sheet },
  }));
  expect(headsOf(sheets, "Two")).toEqual(["One1", "Two"]);
  // the columns' names say what a row's numbers are; code says nothing of the kind
  const data = (text: string) => [{ ...piece("p1", text), code: true }];
  expect(headsOf(data("```csv\nmonth,roof\nMay,85\n```"), "p1")).toEqual(["month,roof"]);
  expect(headsOf(data("```ts\nimport a;\n```"), "p1")).toEqual([]);
});

test("a date of the heading is no number of the model's; no quote rests on the heading alone", () => {
  const meeting = {
    ...fact("a", "Claire chose Nordic.", "a.md"),
    heads: ["Meeting, 11 February 2026"],
  };
  const facts = new Map([["a", meeting]]);
  const check = (text: string, computed?: object) =>
    codeCheck({ text, facts: ["a"], ...(computed && { computed }) } as never, facts, () => true);
  expect(check("On 11 February 2026 Claire chose Nordic.")).toBeUndefined();
  expect(check("On 12 February 2026 Claire chose Nordic.")).toContain("12");
  expect(check("2037 in all.", { op: "sum", of: ["11", "2026"], result: "2037" })).toContain("11");
  expect(claimOf({ text: "February", facts: ["a"] }, facts)).toEqual({
    text: "February",
    quotes: [{ path: "a.md", text: "Claire chose Nordic.", heads: ["Meeting, 11 February 2026"] }],
  });
  // digits within a word are a name's
  expect(unknownNumbers("A2UI and i18n, B2B", new Set())).toEqual([]);
  expect(unknownNumbers("EUR200, 3D and v2", new Set())).toEqual(["200", "3", "2"]);
});

test("a number worked out in steps: each is checked, and uses the facts' numbers or those before it", () => {
  const offer = fact(
    "a",
    "Roof 17,800 euros, scaffolding 2,900, battens 60 each; VAT is 10 percent.",
  );
  const facts = new Map([
    ["a", offer],
    ["b", fact("b", "12 square metres are rotten.")],
  ]);
  const check = (text: string, computed: object) =>
    codeCheck({ text, facts: ["a", "b"], computed } as never, facts, () => true);
  const battens = { op: "product", of: ["12", "60"], result: "720" };
  const total = { op: "sum", of: ["17,800", "2,900", "720"], result: "21,420" };
  expect(
    check("21,420 euros, 720 of them for battens.", { ...total, steps: [battens] }),
  ).toBeUndefined();
  expect(check("21,420 euros.", total)).toContain("720) are not all in its sources");
  expect(check("21,420 euros.", { ...total, steps: [{ ...battens, result: "730" }] })).toBe(
    "730 is not what its numbers make (720).",
  );
  const vat = { op: "percent", of: ["10 percent", "17,800"], result: "1,780" };
  expect(check("1,780 euros of VAT.", vat)).toBeUndefined();
  expect(check("1,780 euros of VAT.", { ...vat, of: ["17,800"] })).toContain("is not what");
  const claim = claimOf(
    { text: "x", facts: ["a"], computed: { ...total, steps: [battens] } } as never,
    facts,
  );
  expect(claim.note).toContain("720 was worked out (product) from 12 and 60");
  expect(claim.note).toContain("21,420 was worked out (sum)");
});

test("a tick in a report saved before names of code were shown as code is still found", () => {
  const code = { ...fact("a", "`a_b` starts", "a.md"), statement: "`a_b` starts" };
  const coverage = emptyCoverage();
  takeTicks(coverage, "- [x] \\`a\\_b\\` starts ([a.md](../a.md))\n", [code], "site");
  expect(coverage.skip).toEqual(["a"]);
});
