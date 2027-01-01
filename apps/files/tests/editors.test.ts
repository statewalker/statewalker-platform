// The Markdown editors: CodeMirror with its preview by default, Portable Text when the setting
// "Markdown editor" says so, every one of them through Open With; text files in CodeMirror.

import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import { EditorsFor, OpenResource, OpenWith, WriteFile } from "@statewalker/system.files/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "test/editors";
const NOTE = "resource://notes/a.md";

async function eventually(check: () => Promise<boolean>, ms = 10_000) {
  for (const end = Date.now() + ms; !(await check()); )
    if (Date.now() > end) throw new Error(`timed out waiting for ${check}`);
    else await new Promise((r) => setTimeout(r, 50));
}

test("Markdown opens in the editor the setting names; Open With offers the others", async () => {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  await run(WriteFile, { uri: NOTE, text: "# A\n" });
  await run(WriteFile, { uri: "resource://notes/b.json", text: "{}" });
  const tab = new Subscriber("tab", h.connect(RT));
  const main = (id: string) => tab.components(id).find((c) => c.id === "body")?.component;

  expect((await run(EditorsFor, { uri: NOTE })).editors.map((e: Json) => e.id)).toEqual([
    "org.statewalker.portable-text/editor",
    "org.statewalker.markdown/editor",
    "system.files/text-editor",
  ]);
  const { surfaceId } = await run(OpenResource, { uri: NOTE });
  await tab.until(() => tab.components(surfaceId).length);
  expect(main(surfaceId)).toBe("RichTextEditor");

  await run(SetSetting, {
    key: "system.files/markdown-editor",
    value: "org.statewalker.markdown/editor",
    scope: "workspace",
  });
  expect(await tab.act(surfaceId, "close")).toEqual({ ok: true });
  await tab.until(() => !tab.surfaces().includes(surfaceId));
  const source = await run(OpenResource, { uri: NOTE });
  expect(source.surfaceId).toBe(`editor:${NOTE}`);
  await tab.until(() => main(source.surfaceId) === "MarkdownEditor");
  // the choice taken back: the rich text again
  await run(SetSetting, { key: "system.files/markdown-editor", value: null, scope: "workspace" });
  expect(await tab.act(source.surfaceId, "close")).toEqual({ ok: true });
  await tab.until(() => !tab.surfaces().includes(source.surfaceId));
  const rich = await run(OpenResource, { uri: "resource://notes/a.md" });
  expect(rich.surfaceId).toBe(`editor:${NOTE}`);
  await tab.until(() => main(rich.surfaceId) === "RichTextEditor");
  // with its data: a write of a text says which version it is made over
  await tab.until(() => tab.model(rich.surfaceId)?.meta);
  // typed in the rich-text editor (a write of its draft), saved as Markdown
  expect(await tab.write(rich.surfaceId, "/text", "# A\n\nmore\n")).toEqual({ ok: true });
  expect(await tab.act(rich.surfaceId, "save")).toEqual({ ok: true });
  expect(await h.api("runtime", RT, "call", NOTE, "system.files/content", "text")).toBe(
    "# A\n\nmore\n",
  );

  const json = await run(OpenResource, { uri: "resource://notes/b.json" });
  await tab.until(() => tab.components(json.surfaceId).length);
  expect(main(json.surfaceId)).toBe("CodeEditor");
  h.sleep();
}, 60_000);

test("Open With names the editors; opening an open file again brings it to the front", async () => {
  const h = localHost(catalog);
  const R = "test/open-with";
  const run = (command: { id: string }, args: object) =>
    h.api("runtime", R, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", R, "create", {
    id: R,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  await run(WriteFile, { uri: NOTE, text: "# A\n" });
  await run(WriteFile, { uri: "resource://notes/b.md", text: "# B\n" });
  const tab = new Subscriber("tab", h.connect(R));

  // the dialog's choices are the editors' names, the default marked, then Configure and Cancel
  const chosen = run(OpenWith, { uri: NOTE });
  await tab.until(() => tab.model("workbench")?.dialog);
  const dialog = tab.model("workbench").dialog;
  expect(dialog.choices.map((c: Json) => c.label)).toEqual([
    "Rich Text (default)",
    "Markdown Editor (source and preview)",
    "Text Editor",
    "Configure Default Editor for '*.md'…",
    "Cancel",
  ]);
  await tab.act("workbench", "answer", {
    id: dialog.id,
    choice: "org.statewalker.markdown/editor",
  });
  expect(await chosen).toEqual({
    surfaceId: `editor:${NOTE}#org.statewalker.markdown/editor`,
  });

  // a.md, then b.md, then a.md again: the workbench asks the pages to show a.md's editor
  const a = (await run(OpenResource, { uri: NOTE })).surfaceId;
  await run(OpenResource, { uri: "resource://notes/b.md" });
  await tab.until(() => tab.model("workbench")?.focus?.id === "editor:resource://notes/b.md");
  const before = tab.model("workbench").focus.n;
  expect((await run(OpenResource, { uri: NOTE })).surfaceId).toBe(a);
  await tab.until(() => tab.model("workbench").focus.n > before);
  expect(tab.model("workbench").focus.id).toBe(a);
  h.sleep();
}, 60_000);

test("an editor saves what is typed by itself; typing during a save is kept", async () => {
  const h = localHost(catalog);
  const R = "test/autosave";
  const run = (command: { id: string }, args: object) =>
    h.api("runtime", R, "run", command.id, args) as Promise<Json>;
  const content = () => h.api("runtime", R, "call", NOTE, "system.files/content", "text");
  await h.api("runtime", R, "create", {
    id: R,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  await run(WriteFile, { uri: NOTE, text: "# A\n" });
  const tab = new Subscriber("tab", h.connect(R));
  const { surfaceId } = await run(OpenResource, { uri: NOTE });
  await tab.until(() => tab.model(surfaceId)?.text === "# A\n");

  expect(await tab.write(surfaceId, "/text", "# A\n\none\n")).toEqual({ ok: true });
  await eventually(async () => (await content()) === "# A\n\none\n");
  // the reload that follows a save does not take back what was typed meanwhile
  expect(await tab.write(surfaceId, "/text", "# A\n\none\ntwo\n")).toEqual({ ok: true });
  await eventually(async () => (await content()) === "# A\n\none\ntwo\n");
  expect(tab.model(surfaceId).text).toBe("# A\n\none\ntwo\n");
  h.sleep();
}, 60_000);

test("a wake does not write saved typing back over a write made while asleep", async () => {
  // The merge gate on statewalker/statewalker-platform#213: the stored snapshot must learn that
  // the autosave covered the typing, or the wake autosaves it again over the newer file. Here
  // the explorer's change after a save also stores it; webrun-views' own test covers a save
  // that nothing else follows.
  const h = localHost(catalog);
  const R = "test/wake-write";
  const run = (command: { id: string }, args: object) =>
    h.api("runtime", R, "run", command.id, args) as Promise<Json>;
  const TXT = "resource://notes/a.txt";
  const content = () => h.api("runtime", R, "call", TXT, "system.files/content", "text");
  await h.api("runtime", R, "create", {
    id: R,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  await run(WriteFile, { uri: TXT, text: "# A\n" });
  const tab = new Subscriber("tab", h.connect(R));
  const { surfaceId } = await run(OpenResource, { uri: TXT });
  await tab.until(() => tab.model(surfaceId)?.text === "# A\n");
  expect(await tab.write(surfaceId, "/text", "# typed\n")).toEqual({ ok: true });
  await eventually(async () => (await content()) === "# typed\n");
  expect(await tab.write(surfaceId, "/text", "# typed again\n")).toEqual({ ok: true });
  await eventually(async () => (await content()) === "# typed again\n");
  h.sleep();

  await run(WriteFile, { uri: TXT, text: "# written while asleep\n" });
  const woken = new Subscriber("woken", h.connect(R));
  await woken.until(() => woken.model(surfaceId)?.text !== undefined);
  await new Promise((r) => setTimeout(r, 1500)); // past the autosave delay
  expect(await content()).toBe("# written while asleep\n");
  expect(woken.model(surfaceId).text).toBe("# written while asleep\n");
  h.sleep();
}, 60_000);

test("a file opens by URI; a missing one is refused, naming it (apps/files' files.e2e)", async () => {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  await run(WriteFile, { uri: "resource://notes/src/hello.ts", text: "export {};\n" });
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(OpenResource, { uri: "resource://notes/src/hello.ts" });
  await tab.until(() => tab.components(surfaceId).length);
  await expect(run(OpenResource, { uri: "resource://notes/nope.md" })).rejects.toThrow(/nope\.md/);
  expect(tab.surfaces().some((s) => s.includes("nope.md"))).toBe(false);
});

test("an SVG opens as a drawing, or as text; a GIF in the image viewer, its thumbnail never sized 0xNaN (#255's gate)", async () => {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  await run(WriteFile, {
    uri: "resource://notes/a.svg",
    text: '<svg xmlns="http://www.w3.org/2000/svg"/>',
  });
  const svg = (await run(EditorsFor, { uri: "resource://notes/a.svg" })).editors;
  expect(svg.find((e: Json) => e.default)?.id).toBe("org.statewalker.svg/editor");
  expect(svg.map((e: Json) => e.id)).toContain("system.files/text-editor");
  expect(svg.map((e: Json) => e.id)).not.toContain("org.statewalker.image/viewer");

  // GIF89a, 1x1
  const gif = "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  await run(WriteFile, { uri: "resource://notes/a.gif", base64: gif });
  const editors = (await run(EditorsFor, { uri: "resource://notes/a.gif" })).editors;
  expect(editors.find((e: Json) => e.default)?.id).toBe("org.statewalker.image/viewer");
  const thumb = await h.api("runtime", RT, "open", "resource+thumb://notes/a.gif");
  expect(JSON.stringify(thumb)).not.toMatch(/NaN/);
});
