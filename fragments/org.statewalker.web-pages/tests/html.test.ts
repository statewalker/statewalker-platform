// HTML into paragraphs, lists, tables and code, as Markdown; and text made to harm its reader.

import { blocksToMarkdown, MAX_CONTENT } from "@statewalker/system.files/content";
import { expect, test } from "vitest";
import { Budget, blocksOf, itemsOf, type ReadOptions } from "../src/html.js";

const markdown = (html: string, options: Partial<ReadOptions> = {}) => {
  let n = 0;
  return blocksToMarkdown(
    blocksOf(itemsOf(html, { budget: new Budget(), ...options }), () => `${n++}`),
  );
};
const reasonOf = (html: string) => {
  try {
    markdown(html);
  } catch (e) {
    return (e as { reason?: string }).reason ?? e;
  }
  return undefined;
};

test("headings, marks, links, quotes, code and rules", () => {
  expect(
    markdown(
      `<h2>Caf&eacute;&nbsp;&amp; co</h2><p>A <b>bold </b>word, <i>an <a href="b.html">inner</a></i>
       link,<br>a <code>name</code> and <a href="javascript:alert(1)">none</a><a href="#x">.</a></p>
       <blockquote><p>said</p></blockquote><hr>
       <pre class="language-ts"><code>const a = 1;\n  if (a) b();\n</code></pre>`,
      { base: "https://example.com/a/" },
    ),
  ).toBe(
    [
      "## Café & co",
      "A **bold** word, _an_ [_inner_](https://example.com/a/b.html) link,  \na `name` and none.",
      "> said",
      "---",
      "```ts\nconst a = 1;\n  if (a) b();\n```",
    ].join("\n\n"),
  );
});

test("lists: inner ones, several paragraphs in an item", () => {
  const md = markdown(
    "<ul><li><p>one</p><p>more</p></li><li>two<ol><li>first</li><li>second</li></ol></li></ul><p>after</p>",
  );
  expect(md).toMatch(/^- one {2}\nmore\n- two\n +1\. first\n +2\. second\n\nafter$/);
});

test("tables; one that only places the page's text is no table", () => {
  expect(
    markdown(
      "<table><tr><th>a</th><th>b</th></tr><tr><td colspan=2><p>c</p><ul><li>d</li></ul></td></tr></table>",
    ),
  ).toMatch(/^\| a \| b \|\n\| --- \| --- \|\n\| c.*d \| +\|$/);
  expect(markdown("<table><tr><td><h2>A</h2><p>b</p></td></tr></table>")).toBe("A\n\nb");
});

test("what is no text, and what is around the main one, is left out", () => {
  const html =
    "<head><title>t</title></head><nav>menu</nav><p>te\u00adxt</p><script>x < y</script><p hidden>no</p><svg><text>no</text></svg><footer>end</footer>";
  expect(markdown(html)).toBe("menu\n\ntext\n\nend");
  expect(markdown(html, { main: true })).toBe("text");
});

test("a part begins at an element named in the contents", () => {
  const parts = new Map([
    ["one", { title: "One", level: 2 }],
    ["two", { title: "Two", level: 1 }],
  ]);
  expect(markdown('<p id="one">ONE</p><p>a</p><div id="two"/><p>b</p>', { parts })).toBe(
    "## ONE\n\na\n\n# Two\n\nb",
  );
});

test.each([
  ["elements one in another", "<div>".repeat(100_000)],
  ["many elements", "<p>a</p>".repeat(400_000)],
  ["a long text", `<p>${"a b ".repeat(MAX_CONTENT / 4 + 1)}</p>`],
  ["columns without end", `<table><tr>${'<td colspan="9999">a'.repeat(10_000)}</table>`],
])(
  "refused: %s",
  (_, html) => {
    const from = performance.now();
    expect(reasonOf(html)).toBe("too-large");
    // about a second; unbounded, minutes. A loaded machine may take some seconds
    expect(performance.now() - from).toBeLessThan(20_000);
  },
  30_000,
);

test.each([
  ["tags left open", "<b><a href=x>".repeat(150)],
  ["signs of Markdown", `<p>${"*_`[".repeat(20_000)}</p>`],
  ["a tag without an end", `<p ${"a=".repeat(500_000)}`],
  ["spaces in code", `<pre>a${" ".repeat(1_000_000)}b</pre>`],
  ["lines in code", `<pre>${"\n".repeat(1_000_000)}b</pre>`],
])("read in time: %s", (_, html) => {
  const from = performance.now();
  reasonOf(html);
  expect(performance.now() - from).toBeLessThan(3000);
});
