// The links of a Markdown text (src/markdown-links.ts): which are read and where they stand, where
// they lead, what they become when a file moves; and that a text made to be slow is not.

import { hrefTo, pathOf } from "@statewalker/system.files/addresses";
import { expect, test } from "vitest";
import { linksIn, Names, relink } from "../src/markdown-links.js";

const hrefs = (text: string) =>
  linksIn(text).map((l) => {
    // what stands at its place is its address, as written
    expect(text.slice(l.start, l.end).replace(/\\(.)/g, "$1").trim()).toBe(l.href);
    return (l.wiki ? "w:" : "") + l.href;
  });

test("links, pictures, definitions and [[names]] are read", () => {
  expect(hrefs("[a](x.md) and ![b](<my pic.png> \"t\"), [c]( y.md 'title' )")).toEqual([
    "x.md",
    "my pic.png",
    "y.md",
  ]);
  expect(hrefs("[a](f(1).md) [b](g\\).md) [[Lamp room#Glass|the lamp]] ![[pic.png]]")).toEqual([
    "f(1).md",
    "g).md",
    "w:Lamp room#Glass",
    "w:pic.png",
  ]);
  expect(hrefs("text\n\n[ref]: ../a.md 'T'\n[other]: <b c.md>\n")).toEqual(["../a.md", "b c.md"]);
  expect(hrefs("[![pic](a.png)](b.md)")).toEqual(["a.png", "b.md"]);
});

test("the file that a view block shows is a link, and follows a move as one", () => {
  const block = (args: string) =>
    `\`\`\`view\ncommand: org.statewalker.charts/chart\n${args}\n\`\`\`\n[a](x.md)\n`;
  expect(hrefs(block("args: { file: ../data/costs.csv, title: Costs }"))).toEqual([
    "../data/costs.csv",
    "x.md",
  ]);
  expect(hrefs(block('args:\n  file: "my costs.csv" # last year\n  title: file it'))).toEqual([
    "my costs.csv",
    "x.md",
  ]);
  expect(hrefs(block("args:\n  file: my costs.csv  # last year\n  profile: b.csv"))).toEqual([
    "my costs.csv",
    "x.md",
  ]);
  expect(hrefs(block('{"args": {"file": "a.csv"}}'))).toEqual(["a.csv", "x.md"]);
  expect(hrefs("```yaml\nfile: a.csv\n```\n")).toEqual([]);

  const files = ["data/costs.csv", "plans/house.md"];
  const text = block("args: { file: ../data/costs.csv, y: cost }");
  expect(after(files, ["data/costs.csv", "cabin/all costs.csv"], "plans/house.md", text)).toContain(
    "{ file: ../cabin/all%20costs.csv, y: cost }",
  );
  expect(after(files, ["plans/house.md", "house.md"], "plans/house.md", text)).toContain(
    "{ file: data/costs.csv, y: cost }",
  );
});

test("code, properties and what only looks like a link are text", () => {
  expect(hrefs("---\nup: '[[No]]'\n---\n[a](x.md)")).toEqual(["x.md"]);
  expect(hrefs("```\n[a](no.md)\n~~~\n```\n[b](x.md)\n~~~js\n[[no]]\n")).toEqual(["x.md"]);
  expect(hrefs("`[a](no.md)` ``[[no]] ` `` ` [b](x.md)")).toEqual(["x.md"]);
  expect(hrefs("- ```sh\n  [a](no.md)\n  ```\n\n> 1. ~~~\n> [a](no.md)\n> ~~~\n[b](x.md)")).toEqual(
    ["x.md"],
  );
  // four spaces make code, but in a list
  expect(hrefs("a\n    [b](x.md)\n\n    h[i](no.md)\n\n    [c](no.md)\n[d](y.md)")).toEqual([
    "x.md",
    "y.md",
  ]);
  expect(hrefs("- a\n\n    [b](x.md)\n\nend\n\n    [c](no.md)")).toEqual(["x.md"]);
  expect(hrefs("[^1]: See [b](x.md)\n[^2]: https://a.b\n[Ada]: hello there")).toEqual(["x.md"]);
  expect(hrefs("\\[[no](x.md) [a](b c.md) [d]() [[ ]] [e](f.md")).toEqual(["x.md"]);
});

test("an address leads to a path of the project, or out of it", () => {
  const at = (href: string) => pathOf(href, "Notes/Day/one.md", "resource://home");
  expect(at("two.md#part")).toBe("Notes/Day/two.md");
  expect(at("../Lamp%20room.md?x")).toBe("Notes/Lamp room.md");
  expect(at("/Top.md")).toBe("Top.md");
  expect(at("resource://home/Top.md")).toBe("Top.md");
  expect(at("100%.md")).toBe("Notes/Day/100%.md");
  for (const out of ["#part", "https://a.b/c.md", "//a.b/c", "../../../x.md", "resource://w/a.md"])
    expect(at(out), out).toBeUndefined();
  for (const [to, from] of [
    ["a b/c(1).md", "x/y/z.md"],
    ["x/y.md", "x/y/z.md"],
    ["x/#1.md", "x/z.md"],
    ["a:b.md", "z.md"],
  ] as const)
    expect(pathOf(hrefTo(to, from), from, "resource://home")).toBe(to);
});

test("a [[name]] is the file at that path, else the one of that name nearest to the top", () => {
  const names = new Names(["a/b/Lamp.md", "a/Lamp.md", "a/pic.png", "Lamp/x.md"]);
  expect(names.find("lamp#part")).toBe("a/Lamp.md");
  expect(names.find("a/b/Lamp")).toBe("a/b/Lamp.md");
  expect(names.find("pic.png")).toBe("a/pic.png");
  expect(names.find("nothing")).toBeUndefined();
});

/** Moves `from` to `to` in a project, and answers `text`, the text of `file`, after it. */
function after(files: string[], [from, to]: [string, string], file: string, text: string) {
  const moved = (path: string) =>
    path === from ? to : path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
  return relink(text, {
    root: "resource://home",
    from: file,
    to: moved(file),
    moved,
    had: (path) => files.some((file) => file === path || file.startsWith(`${path}/`)),
    sees: (path) => files.includes(path),
    whole: false,
    before: new Names(files),
    after: new Names(files.map(moved)),
  }).text;
}

test("links follow a renamed file, each in its own form, and nothing else changes", () => {
  const files = ["a/one.md", "a/Lamp.md", "b/two.md"];
  const text =
    "# T\r\n[x](Lamp.md#g) [x](/a/Lamp.md) <a@b> [x](<../a/Lamp.md>) [[Lamp#g|l]] [o](../b/two.md)  \r\n";
  expect(after(files, ["a/Lamp.md", "c/Lamp (new).md"], "a/one.md", text)).toBe(
    "# T\r\n[x](../c/Lamp%20%28new%29.md#g) [x](/c/Lamp%20%28new%29.md) <a@b> [x](<../c/Lamp%20%28new%29.md>) [[Lamp (new)#g|l]] [o](../b/two.md)  \r\n",
  );
});

test("a moved note's own links still lead where they did; a folder's inner links stay", () => {
  const files = ["a/one.md", "a/Lamp.md", "b/two.md"];
  expect(after(files, ["a/one.md", "one.md"], "a/one.md", "[x](Lamp.md) [y](../b/two.md)")).toBe(
    "[x](a/Lamp.md) [y](b/two.md)",
  );
  expect(after(files, ["a", "z/a"], "a/one.md", "[x](Lamp.md) [y](../b/two.md) [[Lamp]]")).toBe(
    "[x](Lamp.md) [y](../../b/two.md) [[Lamp]]",
  );
});

test("a [[name]] another file takes becomes the path", () => {
  expect(after(["x/a.md", "Lamp.md", "one.md"], ["x/a.md", "x/Lamp.md"], "one.md", "[[a]]")).toBe(
    "[[x/Lamp]]",
  );
});

test("a [[name]] that can't hold the new name stays, and is counted", () => {
  for (const to of ["[draft] x.md", "a|b.md", "C#.md"])
    expect(after(["Lamp.md", "one.md"], ["Lamp.md", to], "one.md", "[[Lamp]]")).toBe("[[Lamp]]");
  const move = {
    root: "resource://home",
    from: "one.md",
    to: "one.md",
    had: () => true,
    sees: () => true,
    whole: false,
    moved: (path: string) => (path === "Lamp.md" ? "C#.md" : path),
    before: new Names(["Lamp.md"]),
    after: new Names(["C#.md"]),
  };
  expect(relink("[[Lamp]] [l](Lamp.md)", move)).toEqual({
    text: "[[Lamp]] [l](C%23.md)",
    changed: 1,
    left: 1,
  });
});

test("a text made to be slow is read at once", () => {
  const n = 200_000;
  const texts = [
    "[[",
    "](",
    "](<",
    "`".concat("[["),
    "[a](b(",
    "\\",
    "``` ",
    "[[a|",
    "`a``b",
    "- ",
    "> 1. ",
    "    ",
    '[a]: b "',
  ].map((s) => s.repeat(n));
  texts.push(Array.from({ length: 1200 }, (_, i) => "`".repeat(i)).join(" "), "---\n".repeat(n));
  const start = performance.now();
  for (const text of texts) linksIn(text);
  expect(performance.now() - start).toBeLessThan(3000);
});
