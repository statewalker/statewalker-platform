// The Markdown fragment on its own test application (statewalker-platform#338): the fragment and
// what it requires (system.files' FileContent, system.l10n's L10n), with system.workbench for
// its settings. Tested through the runtime's commands and its edge: a note's outline and its
// HTML rendition follow its writes; a note opened in its editor shows its text and outline,
// saves, and is listed among the notes opened last, across a sleep; a stranger reaches none of it.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { OpenResource, ReadDocument, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { OutlineOf, RecentOf, SaveMarkdown } from "../src/api.js";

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
