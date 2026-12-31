// What is wrong with what a page shows, found with no knowledge of what it is for: `look` reads a
// part of the page (a view, a dialog, or all of it) in the browser. Each finding is one stable line,
// the same wherever the same cause shows, so that a list of known ones can be kept.
// `selfCheck` shows each rule red on a bad page and quiet on a good one, before it is trusted.

import { createRequire } from "node:module";
import type { Page } from "playwright-core";

const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

/** Loads the accessibility rules into the page (once per document). */
export const arm = (page: Page) => page.addScriptTag({ path: AXE });

/** The findings in the elements of `selector` that show, and in the width of the page. */
export const look = (page: Page, selector = "body"): Promise<string[]> =>
  page.evaluate(async (selector) => {
    // biome-ignore lint/suspicious/noExplicitAny: axe, loaded by `arm`
    const axe = (window as any).axe;
    // what fades or slides in is looked at once it is there (what turns for ever is not waited for)
    const moving = () =>
      document
        .getAnimations()
        .some(
          (a) => a.playState === "running" && a.effect?.getComputedTiming().endTime !== Infinity,
        );
    for (let i = 0; i < 20 && moving(); i++) await new Promise((r) => setTimeout(r, 50));
    const shown = [...document.querySelectorAll<HTMLElement>(selector)].filter(
      (e) => e.getClientRects().length > 0,
    );
    const found = new Set<string>();
    const here = (x: Element) => x.getClientRects().length > 0;
    // a box with nothing in it shows nothing
    const full = (e: HTMLElement) =>
      e.innerText.trim() !== "" ||
      [
        ...e.querySelectorAll("button, input, select, textarea, img, svg, canvas, video, iframe"),
      ].some(here);
    if (!shown.some(full)) found.add("nothing shows");
    /** An element by what stays the same from one run to the next: its tag, role and first class. */
    const kind = (html: string) => {
      const [, tag = "?"] = /^<([\w-]+)/.exec(html) ?? [];
      const role = /\srole="([^"]+)"/.exec(html)?.[1];
      const cls = /\sclass="([\w-]+)/.exec(html)?.[1];
      return `${tag}${role ? `[role=${role}]` : ""}${cls ? `.${cls}` : ""}`;
    };
    if (shown.length > 0) {
      const { violations } = await axe.run(
        { include: shown, exclude: [["iframe"]] },
        { resultTypes: ["violations"], iframes: false },
      );
      for (const v of violations)
        if (v.impact === "critical" || v.impact === "serious")
          for (const n of v.nodes) found.add(`${v.id}: ${kind(n.html)}`);
    }
    for (const e of shown) {
      // what a person writes themselves, or reads as code, may hold anything
      const lines: string[] = [];
      const texts = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const { parentElement: x, data } = texts.currentNode as Text;
        const own = "script, style, [contenteditable=true], textarea, pre, code, .cm-editor";
        if (x && here(x) && !x.closest(own)) lines.push(data);
      }
      const text = lines.join("\n");
      if (/\b(?:org\.statewalker|system)\.[a-z-]+\/[a-z-]+/.test(text))
        found.add("text: the id of a command or a view");
      if (/\bresource:\/\//.test(text)) found.add("text: a resource:// address");
      if (/\[object \w+\]|\bundefined\b|\bNaN\b/.test(text))
        found.add("text: a value of the program");
      if (/Something went wrong/.test(text)) found.add("text: Something went wrong");
    }
    if (document.documentElement.scrollWidth > innerWidth + 1)
      found.add("the page scrolls sideways");
    return [...found].sort();
  }, selector);

const BAD = `<main id="v" style="width:3000px"><button></button><p>Run org.statewalker.notes/show <b>now</b></p>
  <p>Saved resource://notes/a.md</p><p>undefined <i>items</i></p>
  <div>Something went wrong <b>again</b></div></main>`;
const GOOD = `<main id="v"><button>Add</button><p>Saved a.md</p><p>Undefined behaviour</p>
  <pre>org.statewalker.notes/show resource://notes/a.md undefined</pre></main>`;

export async function selfCheck(page: Page) {
  const see = async (body: string, selector = "#v") => {
    await page.setContent(`<!doctype html><html lang="en"><title>t</title>${body}</html>`);
    await arm(page);
    return look(page, selector);
  };
  const same = (what: string, found: string[], expected: string[]) => {
    if (found.join("\n") !== expected.join("\n"))
      throw new Error(`The rules are wrong on ${what}: ${JSON.stringify(found)}`);
  };
  same("a bad page", await see(BAD), [
    "button-name: button",
    "text: Something went wrong",
    "text: a resource:// address",
    "text: a value of the program",
    "text: the id of a command or a view",
    "the page scrolls sideways",
  ]);
  same("a good page", await see(GOOD), []);
  same(
    "a view of empty boxes",
    await see(`<main><div id="v"><p style="height:9px"></p></div></main>`),
    ["nothing shows"],
  );
  same(
    "a view that is a picture",
    await see(`<main id="v"><svg width="9" height="9"></svg></main>`),
    [],
  );
  same("a view that is not there", await see(GOOD, "#other"), ["nothing shows"]);
}
