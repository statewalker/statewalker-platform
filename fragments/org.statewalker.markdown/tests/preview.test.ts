// @vitest-environment jsdom
// The views a text shows, in the preview: the places the page fills are those the runtime lists for
// the same text, and stay as they are while the text around them is typed.

import type {
  ClientElement,
  ComponentRender,
  EditorTool,
  InstanceContext,
} from "@statewalker/core.sdk/client";
import { breakpointsOf } from "@statewalker/system.files/breakpoints";
import { provideCells } from "@statewalker/system.files/cells";
import { callsIn } from "@statewalker/system.files/embedded-calls";
import { slotOf } from "@statewalker/system.files/embeds";
import { expect, test, vi } from "vitest";
import { MARKDOWN_EDITOR, MARKDOWN_NOTE, PAGE_SLOT } from "../src/api.js";
import { activate } from "../src/client.js";
import { createRenderer, sectionOf } from "../src/render.js";

const HERE = "resource://notes/a.md";
const TEXT = `# A

\`\`\`view
command: x/search
args: { q: "<b>" }
\`\`\`

> - in a list
>
>   ~~~view
>   command: x/two
>   ~~~

![Costs](b.md#sum) ![](my%20plan.pdf) ![](<c d.docx>) ![](a.png)

\`\`\`js
command: x/none
\`\`\`
`;

const slots = (html: string) => {
  const element = document.createElement("div");
  element.innerHTML = html;
  return [...element.querySelectorAll<HTMLElement>("[data-embed-slot]")].map(
    (e) => e.dataset.embedSlot,
  );
};

test("the places drawn are the calls the runtime finds in the text", () => {
  const drawn = slots(createRenderer(HERE, { embeds: true })(TEXT));
  expect(drawn).toHaveLength(5);
  expect(drawn).toEqual(callsIn(TEXT, HERE).map(slotOf));
  // a block still being written is no call; nor is any where nothing fills them
  expect(slots(createRenderer(HERE, { embeds: true })("```view\ncommand: x/sea"))).toEqual([]);
  expect(slots(createRenderer(HERE)(TEXT))).toEqual([]);
});

test("a note shown inside another keeps its views while its text changes, and leaves none behind", () => {
  const made = new Map<string, ComponentRender<never>>();
  activate({ define: (name: string, render: never) => made.set(name, render) } as never);
  const places: HTMLElement[] = [];
  const stop = vi.fn();
  const embed = vi.fn((element: HTMLElement) => {
    places.push(element);
    return stop;
  });
  const open = vi.fn(async () => undefined);
  const context = { embed, open, content: { read: async () => undefined } };
  const note = made.get(MARKDOWN_NOTE)?.(
    { title: "A", uri: HERE, text: `one\n\n${TEXT}\n- [ ] todo\n` } as never,
    context as unknown as InstanceContext,
  ) as ClientElement;
  expect(embed).toHaveBeenCalledTimes(5);
  // only to read
  expect(note.element.querySelector<HTMLInputElement>("input")?.disabled).toBe(true);
  note.element.querySelector("button")?.click();
  expect(open).toHaveBeenCalledWith(HERE, { newTab: false });
  note.update?.({ title: "A", uri: HERE, text: `two\n\n${TEXT}` });
  expect(embed).toHaveBeenCalledTimes(5);
  expect(places.every((place) => note.element.contains(place))).toBe(true);
  note.update?.({ title: "A", uri: HERE, text: "[a](a.ts#L4-L9) [b](a.ts#L4) [c](a.ts#l4)" });
  for (const a of note.element.querySelectorAll("a")) a.click();
  expect(open.mock.calls.slice(1).map((call: unknown[]) => call[1])).toEqual([
    { newTab: false, place: { startLine: 4, endLine: 9 } },
    { newTab: false, place: { startLine: 4 } },
    { newTab: false, place: { section: "l4" } },
  ]);
  note.update?.({ title: "A", uri: HERE, text: "three" });
  expect(stop).toHaveBeenCalledTimes(5);
  note.dispose?.();
  expect(stop).toHaveBeenCalledTimes(5);
});

test("a note's own links and headings are apart from those of a note shown in it", () => {
  const made = new Map<string, ComponentRender<never>>();
  activate({ define: (name: string, render: never) => made.set(name, render) } as never);
  const open = vi.fn(async () => undefined);
  const draw = (uri: string, text: string, embed: InstanceContext["embed"]) =>
    made.get(MARKDOWN_NOTE)?.(
      { title: "", uri, text } as never,
      { embed, open, content: { read: async () => undefined } } as unknown as InstanceContext,
    ) as ClientElement;
  const inner = draw("resource://notes/b.md", "# Rest\n\n[c](c.md)\n", () => () => undefined);
  const outer = draw(HERE, "![b](b.md)\n\n# Rest\n\n[to it](#rest)\n", (place) => {
    place.replaceChildren(inner.element);
    return () => undefined;
  });
  document.body.replaceChildren(outer.element);
  const link = (name: string) =>
    [...outer.element.querySelectorAll("a")].find((a) => a.textContent === name);
  link("c")?.click();
  expect(open).toHaveBeenCalledTimes(1);
  const shown: Element[] = [];
  Element.prototype.scrollIntoView = function () {
    shown.push(this);
  };
  link("to it")?.click();
  expect(shown.map((h) => inner.element.contains(h))).toEqual([false]);
});

test("a picture of another site is a link where none is to be loaded", () => {
  const text = "![Plan](https://example.org/a.png?q=1)";
  expect(createRenderer(HERE)(text)).toContain("<img");
  const link = createRenderer(undefined, { remote: false })(text);
  expect(link).not.toContain("<img");
  expect(link).toContain('href="https://example.org/a.png?q=1"');
  // one of the project, in a text with no address of its own, is a link that opens it
  expect(createRenderer(undefined)("![Roof](resource://notes/roof.png)")).toContain(
    'data-file-uri="resource://notes/roof.png"',
  );
});

test("a special block is drawn as one, its words too; another quote stays a quote", () => {
  const draw = (text: string) => {
    const element = document.createElement("div");
    element.innerHTML = createRenderer("resource://p/a.md")(text);
    return element;
  };
  const block = draw("> [!WARNING]\n> Mind **this**\n>\n> - one\n").querySelector(".sw-callout");
  expect(block?.getAttribute("data-tone")).toBe("warning");
  expect(block?.querySelector(".sw-callout-title")?.textContent).toBe("Warning");
  expect(block?.querySelector("strong")?.textContent).toBe("this");
  expect(block?.querySelector("li")?.textContent).toBe("one");
  // a word GitHub doesn't know keeps its name, and looks as a note
  const info = draw("> [!INFO]\n> Text\n").querySelector(".sw-callout");
  expect(info?.getAttribute("data-tone")).toBe("note");
  expect(info?.querySelector(".sw-callout-title")?.textContent).toBe("Info");
  // its links by name are the document's
  const named = draw("> [!NOTE]\n> see [the plan][p] and [p]\n\n[p]: plan.md\n");
  expect(named.querySelectorAll('.sw-callout a[data-file-uri="resource://p/plan.md"]').length).toBe(
    2,
  );
  expect(draw("> [!NOTE] no\n").querySelector("blockquote")).not.toBeNull();
});

test("a link's section stays with it", () => {
  const html = createRenderer(HERE)(
    "[a](offer.md#the-price) [b](resource://notes/a%23b.pdf#page-3) [c](c.md#%C3%A9t%C3%A9) [d](d.md)",
  );
  expect(html).toContain('/offer.md" data-file-section="the-price"');
  expect(html).toContain('"resource://notes/a%23b.pdf" data-file-section="page-3"');
  expect(html).toContain('data-file-section="été"');
  expect(html).toMatch(/d\.md">d</);
  // as agents are told to write them: an address with spaces and parentheses, between < and >
  expect(createRenderer(undefined)("[o](<resource://notes/My offers (1).pdf#page-3>)")).toContain(
    'data-file-uri="resource://notes/My offers (1).pdf" data-file-section="page-3"',
  );
});

test("a section ends at the next heading as high", () => {
  const text = "---\nx: 1\n---\n# A\n\n## The *costs*\n\nTen.\n\n### More\n\nOne.\n\n## Rest\n";
  expect(sectionOf(text, "the-costs")).toBe("## The *costs*\n\nTen.\n\n### More\n\nOne.\n\n");
  expect(sectionOf(text, "Rest")).toBe("## Rest\n");
  expect(sectionOf(text, "none")).toBeUndefined();
});

test("the live cells are drawn by who runs them, in places that stay while the text changes", () => {
  const made = new Map<string, ComponentRender<never>>();
  activate({ define: (name: string, render: never) => made.set(name, render) } as never);
  const shown: { markdown: string; places: readonly HTMLElement[] }[] = [];
  const dispose = vi.fn();
  const drawer = vi.fn(() => ({
    show: (markdown: string, places: readonly HTMLElement[]) => shown.push({ markdown, places }),
    dispose,
  }));
  provideCells(drawer as never);
  let tools: readonly EditorTool[] = [];
  const text = "one\n\n```js cell\n1 + 1\n```\n\n```js\nconst x = 1\n```\n";
  const editor = made.get(MARKDOWN_EDITOR)?.(
    { uri: HERE, text } as never,
    {
      set: vi.fn(),
      action: vi.fn(),
      open: vi.fn(),
      content: { read: async () => undefined },
      tools: (told: readonly EditorTool[]) => {
        tools = told;
      },
    } as unknown as InstanceContext,
  ) as ClientElement;
  expect(drawer).toHaveBeenCalledWith(expect.objectContaining({ ask: true }));
  expect(shown.at(-1)?.places).toHaveLength(1);
  const place = shown.at(-1)?.places[0];
  expect(place?.textContent).toContain("1 + 1");
  vi.useFakeTimers();
  editor.update?.({ uri: HERE, text: text.replace("one", "two") });
  vi.runAllTimers();
  vi.useRealTimers();
  expect(shown.at(-1)?.markdown).toContain("two");
  expect(shown.at(-1)?.places[0]).toBe(place);
  // the layouts are tools: one is on
  const on = () => tools.filter((t) => t.group === "layout" && t.pressed).map((t) => t.id);
  tools.find((t) => t.id === "layout-preview")?.run?.();
  expect(on()).toEqual(["layout-preview"]);
  expect(editor.element.querySelector<HTMLElement>("[data-preview]")?.hidden).toBe(false);
  tools.find((t) => t.id === "layout-edit")?.run?.();
  expect(on()).toEqual(["layout-edit"]);
  expect(editor.element.querySelector<HTMLElement>("[data-preview]")?.hidden).toBe(true);
  editor.dispose?.();
  expect(dispose).toHaveBeenCalledTimes(1);
});

test("the editor of a note a build makes a page of: the page in place of the preview, breakpoints", async () => {
  const made = new Map<string, ComponentRender<never>>();
  activate({ define: (name: string, render: never) => made.set(name, render) } as never);
  const stop = vi.fn();
  const embed = vi.fn((_: HTMLElement, _slot: string) => stop);
  localStorage.setItem("pm.markdown.layout", "split");
  const tools = vi.fn();
  const draw = (page: string) =>
    made.get(MARKDOWN_EDITOR)?.(
      { text: "```js cell\n1\n```\n", uri: HERE, cells: "ask", page } as never,
      {
        embed,
        tools,
        content: { read: async () => undefined },
        set: vi.fn(),
        action: vi.fn(),
      } as unknown as InstanceContext,
    ) as ClientElement;
  const told = () => (tools.mock.lastCall?.[0] as { id: string; run(): void }[]) ?? [];
  const own = (element: HTMLElement) => element.querySelector<HTMLElement>("[data-preview]");

  const paged = draw("yes");
  expect(embed.mock.calls.map(([, slot]) => slot)).toContain(PAGE_SLOT);
  expect(own(paged.element)?.hidden).toBe(true);
  told()
    .find((t) => t.id === "breakpoint")
    ?.run?.();
  expect(breakpointsOf(HERE)).toEqual([1]);
  // a reader who is refused the page has the preview, whatever the layout
  const place = embed.mock.calls.find(([, slot]) => slot === PAGE_SLOT)?.[0] as HTMLElement;
  place.innerHTML = '<div data-closed="running"></div>';
  await Promise.resolve();
  expect([place.hidden, own(paged.element)?.hidden]).toEqual([false, true]);
  (place.firstElementChild as HTMLElement).dataset.closed = "failed";
  await Promise.resolve();
  expect([place.hidden, own(paged.element)?.hidden]).toEqual([true, false]);
  paged.dispose?.();
  expect(stop).toHaveBeenCalled();

  embed.mockClear();
  const plain = draw("");
  expect(embed.mock.calls.map(([, slot]) => slot)).not.toContain(PAGE_SLOT);
  expect(own(plain.element)?.hidden).toBe(false);
  expect(told().some((t) => t.id === "breakpoint")).toBe(false);
  plain.dispose?.();
});
