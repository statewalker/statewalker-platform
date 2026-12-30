// The page made plain for Readability: what stays of it, and when it is not made.

import { expect, test } from "vitest";
import { plainPage } from "../src/plain.js";

test("what Readability looks at stays; what holds nothing to read goes", () => {
  const { html, title, base } = plainPage(
    '<title>A &amp; B</title><base href="/x/"><p class="a" onclick="b()" data-x="1">1 &lt; 2<!-- c --> or 3<br>4</p>' +
      '<button>no</button><script>no()</script><script type="application/ld+json">{"name":"<b>","articleBody":"long"}</script><pre>a\n  b</pre>',
  );
  expect({ title, base }).toEqual({ title: "A & B", base: "/x/" });
  expect(html).toBe(
    '<title>A &amp; B</title><base href="/x/"><p class="a">1 &lt; 2 or 3<br>4</p>' +
      '<script type="application/ld+json">{"name":"\\u003cb>"}</script><pre>a\n  b</pre>',
  );
});

test("a page that would take too long is not made plain; its title and base are known", () => {
  const page = plainPage(
    `<title>T</title><base href="/x/">${"<div>".repeat(390)}${"<p>a</p>".repeat(20_000)}`,
  );
  expect(page).toEqual({ title: "T", base: "/x/" });
});
