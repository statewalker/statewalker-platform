// The search of a site (statewalker/statewalker-root#1165): what its pages say, by their sections,
// in one file of the site, and the box that finds words there. A page reads both when its reader
// comes to the box, and nothing answers but the site itself.

import type { Section } from "./api.js";

/** What the box searches: `[page, title, sections]` of each page. */
export const SEARCH_INDEX = "_search.json";
export const SEARCH_SCRIPT = "_search.js";
export type SearchEntry = [page: string, title: string, sections: Section[]];

/** The most characters kept of a section. */
const LONGEST = 10_000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };
const textOf = (html: string) =>
  html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    // a word goes on over a mark in it
    .replace(/<\/?(a|abbr|b|code|em|i|mark|s|small|span|strong|sub|sup|u)\b[^>]*>/gi, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:#(\d+)|(\w+));/g, (all, code, name) =>
      code ? String.fromCodePoint(Math.min(Number(code), 0x10ffff)) : (ENTITIES[name] ?? all),
    )
    .replace(/[\uE000\uE001]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** What a page says, by its headings. */
export function sectionsOf(html: string): Section[] {
  const sections: Section[] = [];
  const add = (section: Section) => {
    if (section.text || section.title) sections.push(section);
  };
  let from = 0;
  let heading: Pick<Section, "id" | "title"> = {};
  for (const m of html.matchAll(/<h([1-6]) id="([^"]*)">([\s\S]*?)<\/h\1>/g)) {
    add({ ...heading, text: textOf(html.slice(from, m.index)).slice(0, LONGEST) });
    heading = { id: m[2] as string, title: textOf(m[3] as string) };
    from = m.index + m[0].length;
  }
  add({ ...heading, text: textOf(html.slice(from)).slice(0, LONGEST) });
  return sections;
}

export const SEARCH_BOX =
  '<search class="search"><input type="search" placeholder="Search" aria-label="Search" autocomplete="off"><ol aria-live="polite"></ol></search>';

/** The box: every word asked for begins a word of the section, of its title or of its page's. */
export const SEARCH_CODE = `const input = document.querySelector(".search input"), list = document.querySelector(".search ol");
const plain = (text) => text.normalize("NFKD").replace(/\\p{M}/gu, "").toLowerCase();
const words = (text) => plain(text).match(/[\\p{L}\\p{N}]+/gu) ?? [];
let index;
const read = () => index ??= fetch(new URL("${SEARCH_INDEX}", import.meta.url)).then((r) => {
  if (!r.ok) throw new Error(r.statusText);
  return r.json();
}).then((pages) => pages.flatMap(([page, title, sections]) => sections.map((section) => ({
  page, title, id: section.id, heading: section.title, text: section.text,
  inPage: words(title), inTitle: words(section.title ?? ""), inText: words(section.text),
})))).catch((e) => { index = undefined; throw e; });
const scoreOf = (one, asked) => {
  let score = 0;
  for (const word of asked) {
    const starts = (w) => w.startsWith(word);
    const found = (one.inTitle.some(starts) && 8) || (one.inPage.some(starts) && 4) || (one.inText.some(starts) && 1);
    if (!found) return 0;
    score += found + (one.inTitle.includes(word) || one.inText.includes(word) ? 1 : 0);
  }
  return score;
};
const shortOf = (text, asked) => {
  const at = Math.max(0, ...asked.map((word) => plain(text).indexOf(word)));
  const from = at > 40 ? text.indexOf(" ", at - 40) + 1 : 0;
  return (from ? "… " : "") + text.slice(from, from + 100) + (text.length > from + 100 ? " …" : "");
};
const show = async () => {
  const asked = words(input.value);
  const said = input.value;
  const all = asked.length ? await read() : [];
  if (said !== input.value) return;
  const found = all.map((one) => [scoreOf(one, asked), one]).filter(([score]) => score).sort(([a], [b]) => b - a).slice(0, 10);
  list.replaceChildren(...found.map(([, { page, title, id, heading, text }]) => {
    const link = document.createElement("a");
    link.href = new URL(page.split("/").map(encodeURIComponent).join("/") + (id ? "#" + encodeURIComponent(id) : ""), import.meta.url).href;
    link.append(heading && heading !== title ? title + " › " + heading : title);
    const short = document.createElement("small");
    short.textContent = shortOf(text, asked);
    link.append(short);
    const item = document.createElement("li");
    item.append(link);
    return item;
  }));
};
input?.addEventListener("focus", () => read().catch(() => {}));
input?.addEventListener("input", () => show().catch(() => {}));
input?.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { input.value = ""; show(); }
  if (e.key === "Enter") list.querySelector("a")?.click();
});
`;
