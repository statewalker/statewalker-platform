// Pages made to be slow to read are read, or refused, in time: in seconds, also on a busy machine,
// where they took minutes.

import { expect, test } from "vitest";
import { pageText } from "../src/page.js";

const TEXT = `<p>${"The sea rises and falls twice a day, as the moon pulls it. ".repeat(20)}</p>`;
const spaces = " ".repeat(1_000_000);
const letters = "a".repeat(1_000_000);
const deep = (html: string) => `${"<div>".repeat(390)}${html}${"</div>".repeat(390)}`;

const whole = (body: string, head = "<title>t</title>") =>
  `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const data = (name: string, headline: string) =>
  `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Article", name, headline })}</script>`;

test.each([
  ["line ends", `<p>${"word a<br>".repeat(140_000)}</p>`],
  ["short pieces", `<p>${"a <b>b</b> ".repeat(60_000)}</p>`],
  ["spaces in a style", `<div style="display:${spaces}x">${TEXT}</div>`],
  ["spaces in a property", `<head><meta property="a${spaces}x" content="q"></head>${TEXT}`],
  ["spaces in a name", `<head><meta name="a${spaces}x" content="q"></head>${TEXT}`],
  ["a set of pictures", `<div><img srcset="${letters} x" src="a.png">${TEXT}</div>`],
  ["an attribute of a picture", `<div><img data-src="${letters} ${spaces}x">${TEXT}</div>`],
  ["a class", `<div class="${letters}${spaces}${letters}">${TEXT}</div>`],
  ["a title", `<title>a${spaces}|${"- ".repeat(100_000)}x</title>${TEXT}`],
  ["spaces in a text", `<div>${TEXT}<p>a${spaces}b</p><pre>${spaces.slice(500_000)}b</pre></div>`],
  ["attributes", `<font ${Array.from({ length: 400_000 }, (_, i) => i).join(" ")}>${TEXT}</font>`],
  ["signs deep in others", deep(`${TEXT}${"<".repeat(1_000_000)}`)],
  ["comments deep in others", deep(`${TEXT}${"a<!---->".repeat(400_000)}`)],
  ["elements deep in others", deep(TEXT + "<p>a</p>".repeat(50_000))],
  ["a text deep in others", deep(`${TEXT}<p>${"a b ".repeat(400_000)}</p>`)],
  ["a button", deep(`${TEXT}<button>${"<".repeat(2_000_000)}</button>`)],
  ["a drawing", deep(`${TEXT}<canvas>${letters.repeat(7)}</canvas>`)],
  ["many paragraphs", whole(`<main><div>${TEXT}</div>${"<p>a.</p>".repeat(100_000)}</main>`)],
  [
    "a long list",
    whole(`<div>${TEXT}<ul>${'<li><a href="/x">a</a></li>'.repeat(60_000)}</ul></div>`),
  ],
  [
    "several long lists",
    whole(`<div>${TEXT}${`<ul>${'<li><img alt="a.jpg"></li>'.repeat(2800)}</ul>`.repeat(6)}</div>`),
  ],
  [
    "words of a title",
    whole(`${TEXT}${"<h1>b</h1>".repeat(50_000)}`, `<title>${"a ".repeat(250_000)}</title>`),
  ],
  [
    "words of a heading",
    whole(
      `${TEXT}<h1>${"b ".repeat(200_000)}</h1><h1>x</h1>`,
      `<title>${"a ".repeat(200_000)}</title>`,
    ),
  ],
  [
    "words of the data",
    whole(
      `${TEXT}${"<h1>b</h1>".repeat(50_000)}`,
      data("a ".repeat(300_000), "b ".repeat(300_000)),
    ),
  ],
  ["data for searches", `<script type="application/ld+json">${spaces}x${spaces}</script>${TEXT}`],
])(
  "read in time: %s",
  (_, html) => {
    const from = performance.now();
    expect(pageText(html, "https://a.example/")?.markdown).toBeTruthy();
    expect(performance.now() - from).toBeLessThan(15_000);
  },
  60_000,
);
