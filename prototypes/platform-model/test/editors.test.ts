// The Markdown editors: CodeMirror with its preview by default, Portable Text when the setting
// "Markdown editor" says so, every one of them through Open With; text files in CodeMirror.

import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { EditorsFor, OpenResource } from "../fragments/explorer/api.ts";
import { WriteFile } from "../fragments/files/api.ts";
import { SetSetting } from "../fragments/workbench/api.ts";
import { localHost } from "../src/hosts/local-host.ts";
import { Subscriber } from "../src/views/subscriber.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "test/editors";
const NOTE = "resource://notes/a.md";

test("Markdown opens in the editor the setting names; Open With offers the others", async () => {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.example.files-app",
  });
  await run(WriteFile, { uri: NOTE, text: "# A\n" });
  await run(WriteFile, { uri: "resource://notes/b.json", text: "{}" });
  const tab = new Subscriber("tab", h.connect(RT));
  const main = (id: string) => tab.components(id).find((c) => c.id === "body")?.component;

  expect((await run(EditorsFor, { uri: NOTE })).editors.map((e: Json) => e.id)).toEqual([
    "markdown/editor",
    "portable-text/editor",
    "files/text-editor",
  ]);
  const { surfaceId } = await run(OpenResource, { uri: NOTE });
  await tab.until(() => tab.components(surfaceId).length);
  expect(main(surfaceId)).toBe("MarkdownEditor");

  await run(SetSetting, {
    key: "org.example.explorer/markdownEditor",
    value: "portable-text/editor",
    scope: "workspace",
  });
  expect(await tab.act(surfaceId, "close")).toEqual({ ok: true });
  await tab.until(() => !tab.surfaces().includes(surfaceId));
  const rich = await run(OpenResource, { uri: "resource://notes/a.md" });
  expect(rich.surfaceId).toBe(`editor:${NOTE}`);
  await tab.until(() => main(rich.surfaceId) === "RichTextEditor");
  // typed in the rich-text editor (a write of its draft), saved as Markdown
  expect(await tab.write(rich.surfaceId, "/text", "# A\n\nmore\n")).toEqual({ ok: true });
  expect(await tab.act(rich.surfaceId, "save")).toEqual({ ok: true });
  expect(await h.api("runtime", RT, "call", NOTE, "files/content", "text")).toBe("# A\n\nmore\n");

  const json = await run(OpenResource, { uri: "resource://notes/b.json" });
  await tab.until(() => tab.components(json.surfaceId).length);
  expect(main(json.surfaceId)).toBe("CodeEditor");
  h.sleep();
}, 60_000);
