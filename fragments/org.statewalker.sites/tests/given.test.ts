// A page added with its text (statewalker/statewalker-root#1183): its citations are checked, it is
// a person's page, and it is written from the site's files only when that is asked for.

// biome-ignore-all lint/suspicious/noTemplateCurlyInString: words of a file
import { Subscriber } from "@statewalker/core.host/testing";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { beforeEach, expect, test } from "vitest";
import { AddPage } from "../src/api.js";
import { type Fact, numbersNamed, renderGiven } from "../src/page.js";
import { CONTENTS, type Json, ROOT, SITE, SOURCES, setup } from "./app.js";
import { model, reset } from "./model.js";

beforeEach(reset);

const sources = [
  { uri: `${ROOT}/src/contract.md`, words: "The budget agreed is 1200 euros." },
  { uri: `${ROOT}/src/notes/bank.txt`, section: "no-such", words: "Payments of 300 euros in May." },
];
const page = {
  uri: SITE,
  title: "What is left?",
  text: "The budget is 1200 euros [1].\n\n- **300** are paid [2]",
  sources,
};

test("a text's own marks stay few: no link, no HTML, no cell of code", () => {
  const facts = [{ id: "a", path: "src/a.md", quote: "Words", place: {} }] as unknown as Fact[];
  const texts = {
    sources: "Sources",
    nothing: "",
    place: () => "",
    data: (f: string) => f,
    modules: "",
    also: (p: string) => `See also: ${p}`,
    flow: (f: string) => f,
  };
  const given = (text: string) => renderGiven({ title: "T", text, folder: "about", facts, texts });
  expect(given("# One [1]\n\n1. **Two [1]** `x`\n   - three")).toBe(
    '# T\n\n## One [1](../src/a.md "Words")\n\n1. **Two [1](../src/a.md "Words")** `x`\n   - three\n\n' +
      "## Sources\n\n1. [src/a.md](../src/a.md): “Words”\n",
  );
  const evil = given(
    "```js\nfetch(1)\n```\n<script>x</script> ${y} ![z](http://e.example)\n    code",
  );
  expect(evil).not.toMatch(/^\s*```/m);
  expect(evil).toContain("\\<script\\>");
  expect(evil).toContain("$&#123;y}");
  expect(evil).toContain("!\\[z\\](");
  expect(evil).not.toMatch(/^ {4}/m);
  expect(numbersNamed("a [1], b [2, 3]. c[4]")).toEqual([1, 2, 3, 4]);
});

test("an answer is kept with its citations, listed, and left as it is by a writing of the site", async () => {
  const a = await setup();
  await a.site();
  const { uri } = await a.run(AddPage, page);
  expect(uri).toBe(`${SITE}/what-is-left.md`);
  const text = (await a.read("about/what-is-left.md")) ?? "";
  expect(text).toContain(
    'The budget is 1200 euros [1](../src/contract.md "The budget agreed is 1200 euros.").',
  );
  expect(text).toContain("- **300** are paid [2](../src/notes/bank.txt");
  expect(text).toMatch(/2\. \[src\/notes\/bank\.txt, lines 1–\d\]/);
  expect(await a.read("about/contents.md")).toContain("- [What is left?](what-is-left.md)");
  expect((await a.states())["what-is-left.md"]).toBe("edited");
  model.asked = [];
  await a.site();
  expect(await a.read("about/what-is-left.md")).toBe(text);
  expect(model.asked).toEqual([]);

  // asked for, it is written from the site's files, and nothing of the answer is taken for a person's
  await a.write("src/left.md", "What is left is 900 euros.\n");
  await a.write("about/what-is-left.md", `${text}\nA note of mine.\n`);
  await a.site({ uri, page: true });
  const again = (await a.read("about/what-is-left.md")) ?? "";
  expect(again).toContain("What is left is 900 euros.");
  expect(again).toContain("A note of mine.");
  expect(again).not.toContain("are paid");
  expect(again.match(/^## Sources$/gm)).toHaveLength(1);
}, 60_000);

test("words that do not stand, and files not all may read, are refused before anything is written", async () => {
  const a = await setup();
  await a.app.call("share", "bob", "editor");
  await a.app.call("share", "carol", "viewer");
  const as = (user: string, input: object) => a.app.runAs(user, AddPage, input) as Promise<Json>;
  const [contract] = sources;
  for (const [change, why] of [
    [
      { sources: [{ ...contract, words: "The budget agreed is 1300 euros." }], text: "x" },
      /not hold/,
    ],
    [{ sources: [{ ...contract, uri: `${ROOT}/src/none.md` }], text: "x" }, /not hold/],
    [{ sources: [{ ...contract, uri: "resource://other/a.md" }], text: "x" }, /no file of/],
    [{ text: "More [3]." }, /names source 3/],
    [{ sources: [], text: "x" }, /one source at least/],
    [{ title: " " }, /a title/],
    [{ uri: `${ROOT}/src` }, /is no site/],
  ] as const)
    await expect(a.run(AddPage, { ...page, ...change })).rejects.toThrow(why);
  await expect(as("carol", page)).rejects.toThrow();
  await a.app.call("setRules", [{ path: `${ROOT}/src/notes`, mode: "hidden", user: "carol" }]);
  await expect(as("bob", page)).rejects.toThrow(/Not everyone/);
  // one that the caller does not see is told of as one that is not there
  await a.app.call("setRules", [{ path: `${ROOT}/src/notes`, mode: "hidden", user: "bob" }]);
  await expect(as("bob", page)).rejects.toThrow(/^No resource|no file of/);
  expect(await a.read("about/contents.md")).toBe(CONTENTS);
  expect(await a.read("about/what-is-left.md")).toBeUndefined();
}, 60_000);

test("without a site, the person picks one of the files' project, and the title", async () => {
  const a = await setup(CONTENTS, SOURCES);
  await a.run(ShowWorkbench);
  const tab = new Subscriber("alice", await a.app.connect());
  const id = dialogsView("alice");
  const { uri: _, ...rest } = page;
  const added = a.run(AddPage, rest);
  const dialog = () => (tab.model(id) as Json)?.dialog;
  await tab.until(() => dialog()?.title === "Add as a Page of a Site");
  await tab.act(id, "answer", { id: dialog().id, choice: "0", values: { title: "Left" } });
  expect(await added).toEqual({ uri: `${SITE}/left.md` });
}, 60_000);
