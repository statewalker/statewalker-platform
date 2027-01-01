// The Markdown fragment on its own test application (statewalker-platform#338): the fragment and
// what it requires (system.files' FileContent, system.l10n's L10n), with system.workbench for
// its settings. Tested through the runtime's commands and its edge: a note's outline and its
// HTML rendition follow its writes; a note opened in its editor shows its text and outline,
// saves, and is listed among the notes opened last, across a sleep; a stranger reaches none of it.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { defineFragment, provide, withServer } from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import {
  BuiltPage,
  Delete,
  OpenResource,
  ReadDocument,
  ReadFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { slotsIn } from "@statewalker/system.files/embedded-calls";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { OutlineOf, PAGE_SLOT, RecentOf, SaveMarkdown } from "../src/api.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const markdown = await fragmentPackage(new URL("..", import.meta.url));

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const NOTE = "resource://notes/plan.md";
const HTML = "resource+html://notes/plan.md";

async function markdownRuntime() {
  const app = await testApplication([l10n, workbench, files, markdown], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  return { app, run };
}

test("a note's outline and its HTML rendition follow its writes", async () => {
  const { app, run } = await markdownRuntime();
  await run(WriteFile, { uri: NOTE, text: "# Plan\n\nSome text.\n\n## Steps\n\n- one\n" });
  expect(await run(OutlineOf, { uri: NOTE })).toEqual([
    { level: 1, text: "Plan" },
    { level: 2, text: "Steps" },
  ]);
  // the rendition the page's preview shows (the runtime's `open`, in process)
  const open = async (uri: string) =>
    ((await app.host.api("runtime", app.runtime, "open", uri)) as { mime: string; body: string })
      .body;
  const html = await open(HTML);
  expect(html).toMatch(/<h1[^>]*>Plan<\/h1>/);
  expect(html).toMatch(/<h2[^>]*>Steps<\/h2>/);
  expect(html).toMatch(/<p>Some text\.<\/p>/);
  // lists, code fences and block quotes as HTML, raw HTML in a note as text (#358)
  await run(WriteFile, {
    uri: NOTE,
    text: "# Plan\n\n- one\n- two\n\n1. first\n2. second\n\n> quoted\n\n```\nlet x = 1;\n```\n\n<b>raw</b>\n",
  });
  const blocks = await open(HTML);
  expect(blocks).toMatch(/<ul>\s*<li>one<\/li>\s*<li>two<\/li>\s*<\/ul>/);
  expect(blocks).toMatch(/<ol>\s*<li>first<\/li>\s*<li>second<\/li>\s*<\/ol>/);
  expect(blocks).toMatch(/<blockquote>\s*<p>quoted<\/p>\s*<\/blockquote>/);
  expect(blocks).toMatch(/<pre><code>let x = 1;\s*<\/code><\/pre>/);
  expect(blocks).not.toContain("<b>raw</b>");

  await run(WriteFile, { uri: NOTE, text: "# Plan B\n" });
  expect(await run(OutlineOf, { uri: NOTE })).toEqual([{ level: 1, text: "Plan B" }]);
  expect(await open(HTML)).toMatch(/Plan B/);
}, 60_000);

test("a note opened in its editor: its text, saved, listed among the last opened", async () => {
  const { app, run } = await markdownRuntime();
  await run(WriteFile, { uri: NOTE, text: "# Plan\n" });
  await run(WriteFile, { uri: "resource://notes/other.md", text: "# Other\n" });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(OpenResource, { uri: NOTE });
  await tab.until(() => tab.model(surfaceId)?.uri === NOTE);
  expect(tab.model(surfaceId).text).toBe("# Plan\n");
  // a page writes nothing of a component marked read-only: the text typed there would be lost
  const body = tab.components(surfaceId).find((c) => c.id === "body");
  expect(body).toBeDefined();
  expect(JSON.stringify(body)).not.toContain("readOnly");
  await run(OpenResource, { uri: "resource://notes/other.md" });
  expect(await run(RecentOf)).toEqual(["resource://notes/other.md", NOTE]);

  const saved = await run(SaveMarkdown, { uri: NOTE, text: "# Plan\n\n## Done\n" });
  expect(saved.outline.map((h: Json) => h.label.trim())).toEqual(["Plan", "Done"]);
  expect((await run(ReadFile, { uri: NOTE })).text).toBe("# Plan\n\n## Done\n");
  // the open editor follows the write
  await tab.until(() => tab.model(surfaceId).text === "# Plan\n\n## Done\n");

  app.sleep();
  expect(await run(RecentOf)).toEqual(["resource://notes/other.md", NOTE]);
}, 60_000);

test("a stranger neither reads a note's outline nor saves it", async () => {
  const { app, run } = await markdownRuntime();
  await run(WriteFile, { uri: NOTE, text: "# Plan\n" });
  await expect(app.runAs("mallory", OutlineOf, { uri: NOTE })).rejects.toThrow();
  await expect(app.runAs("mallory", SaveMarkdown, { uri: NOTE, text: "x" })).rejects.toThrow();
  expect((await run(ReadFile, { uri: NOTE })).text).toBe("# Plan\n");
}, 60_000);

test("a note is read as a document by its headings, as it is written", async () => {
  const { run } = await markdownRuntime();
  await run(WriteFile, { uri: NOTE, text: "# Plan\n\nSome *text*.\n\n## Steps\n\n- one\n" });
  const whole = await run(ReadDocument, { uri: NOTE });
  expect(whole.sections).toEqual([
    { key: "plan", title: "Plan", level: 1, place: { startLine: 1, endLine: 4 } },
    { key: "steps", title: "Steps", level: 2, place: { startLine: 5, endLine: 8 } },
  ]);
  expect((await run(ReadDocument, { uri: NOTE, section: "plan" })).markdown).toBe(
    "# Plan\n\nSome *text*.",
  );
});

/** A page that asks for each slot of the notes it shows, as the preview does, until nothing new
 * comes: what is in what, by title; a line that stands for a view, by its text. */
async function shownIn(tab: Subscriber, root: string) {
  const texts = () =>
    tab.surfaces().filter((id) => tab.model(id)?.surface !== undefined || id === root);
  const uriOf = (id: string) => /resource:\/\/[^#]*/.exec(id)?.[0] ?? "";
  const inside = (id: string) =>
    tab
      .surfaces()
      .filter((other) => tab.model(other)?.surface?.in?.view === id)
      .sort((a, b) => tab.model(a).surface.in.order - tab.model(b).surface.in.order);
  const asked = new Set<string>();
  for (let still = 0; still < 10; still++) {
    for (const id of texts())
      for (const slot of Object.keys(slotsIn(String(tab.model(id)?.text ?? ""), uriOf(id)))) {
        if (asked.has(`${id} ${slot}`)) continue;
        asked.add(`${id} ${slot}`);
        still = 0;
        await tab.act("workbench", "fill", { view: id, slot });
      }
    await new Promise((r) => setTimeout(r, 40));
  }
  const tree = (id: string): Json =>
    inside(id).map((other) => {
      const { title, name, reason } = tab.model(other) as Json;
      const held = tree(other);
      return held.length ? { [title]: held } : (reason ?? title ?? name);
    });
  return tree(root);
}

/** Notes by name, written and the first of them opened, on a page. */
async function shownNotes(notes: Record<string, string>) {
  const { app, run } = await markdownRuntime();
  for (const [name, text] of Object.entries(notes))
    await run(WriteFile, { uri: `resource://notes/${name}`, text });
  await run(ShowWorkbench);
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(OpenResource, {
    uri: `resource://notes/${Object.keys(notes)[0]}`,
  });
  await tab.until(() => tab.model(surfaceId)?.text !== undefined);
  return { run, tab, surfaceId, tree: await shownIn(tab, surfaceId) };
}

const show = (command: string, args: object) =>
  `\`\`\`view\n${JSON.stringify({ command, args })}\n\`\`\`\n`;

test("a note too long for the editor says so, and is never an empty editor (platform#1086)", async () => {
  const { app, run } = await markdownRuntime();
  await run(WriteFile, { uri: NOTE, text: "A line.\n".repeat(130_000) });
  await run(ShowWorkbench);
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(OpenResource, { uri: NOTE });
  await tab.until(() => tab.model(surfaceId)?.message);
  expect(tab.model(surfaceId).message).toBe("This file is too long to open here");
  expect(tab.model(surfaceId).text).toBeUndefined();
});

test("a note shows other files, its own calls, and a section", async () => {
  const { run, tab, surfaceId, tree } = await shownNotes({
    "a.md": `![](b.md#costs)\n\n![](data.csv)\n\n![](gone.md)\n\n${show(WriteFile.id, { uri: NOTE, text: "x" })}`,
    "b.md": "# B\n\n![](c.md)\n\n## Costs\n\nTen.\n\n## Rest\n\nNone.\n",
    "c.md": "# C\n",
    "data.csv": "a,b\n",
  });
  expect(tree).toEqual([
    "b",
    "data.csv",
    "Show a file: No /notes/gone.md",
    expect.stringContaining("can't be run from a text"),
  ]);
  const part = () =>
    tab
      .surfaces()
      .map((id) => tab.model(id) as Json)
      .find((m) => m?.title === "b");
  expect(part().text).toBe("## Costs\n\nTen.\n\n");
  await expect(run(ReadFile, { uri: NOTE })).rejects.toThrow();
  // it follows its file
  await run(WriteFile, { uri: "resource://notes/b.md", text: "# B\n\n## Costs\n\nTwelve.\n" });
  await tab.until(() => /Twelve/.test(part()?.text));
  expect(tab.model(surfaceId)?.text).toContain("b.md");
  // nor does it stand there empty once its file is gone
  await run(Delete, { uri: "resource://notes/b.md", confirm: false });
  await tab.until(() => !part());
}, 60_000);

test("notes that show each other, or themselves, end", async () => {
  const again = "Already shown above";
  expect((await shownNotes({ "a.md": "![](a.md)", "b.md": "" })).tree).toEqual([again]);
  expect((await shownNotes({ "a.md": "![](b.md)", "b.md": "![](a.md)" })).tree).toEqual([
    { b: [again] },
  ]);
}, 60_000);

test("notes in notes go three deep, and a view shows twenty at the most", async () => {
  const deep = await shownNotes({
    "a.md": "![](b.md)",
    "b.md": "![](c.md)",
    "c.md": "![](d.md)",
    "d.md": "![](e.md)",
    "e.md": "end",
  });
  expect(deep.tree).toEqual([{ b: [{ c: [{ d: [expect.any(String)] }] }] }]);
  // each note shows every other: many ways through them, all ended
  const names = [..."abcdefgh"];
  const all = Object.fromEntries(
    names.map((n) => [`${n}.md`, names.map((m) => `![](${m}.md)`).join("\n\n")]),
  );
  const { tab } = await shownNotes(all);
  const notes = tab.surfaces().filter((id) => id.startsWith("slot:") && tab.model(id)?.title);
  expect(notes.length).toBeLessThanOrEqual(20);
  expect(notes.length).toBeGreaterThan(5);
}, 60_000);

test("a note that a build makes a page of has that page beside its text; another note has its preview", async () => {
  const built = defineFragment({
    id: "org.example.built",
    contributes: [
      provide(BuiltPage, {
        level: "workspace",
        create: () => ({
          callOf: async (uri) =>
            uri === NOTE
              ? { command: OpenResource.id, args: { uri: "resource://notes/other.md" } }
              : undefined,
        }),
      }),
    ],
  });
  const app = await testApplication([l10n, workbench, files, markdown, built], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  await run(WriteFile, { uri: NOTE, text: "```js\n1\n```\n" });
  await run(WriteFile, { uri: "resource://notes/other.md", text: "```js\n1\n```\n" });
  await run(ShowWorkbench);
  const tab = new Subscriber("tab", await app.connect());
  const shows = async (uri: string) => {
    const { surfaceId } = await run(OpenResource, { uri });
    await tab.until(() => tab.model(surfaceId)?.options);
    return { surfaceId, shows: tab.model(surfaceId).options.shows };
  };
  expect((await shows("resource://notes/other.md")).shows).toBe("");
  const note = await shows(NOTE);
  expect(note.shows).toBe("yes");
  // the page asks for the slot: what the build's side shows is put there
  await tab.act("workbench", "fill", { view: note.surfaceId, slot: PAGE_SLOT });
  await tab.until(() => tab.surfaces().some((id) => id.startsWith("slot:")));
}, 60_000);
