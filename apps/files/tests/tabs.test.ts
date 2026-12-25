// Each page has its own tabs of files (statewalker/statewalker-root#1082, step 8): a file opens on
// the page that asked, a moved one stays in its tab and its editor, and an editor closes, saving what
// was typed, with the last tab.

import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import { OpenResource, ReadFile, Rename, WriteFile } from "@statewalker/system.files/api";
import {
  dialogsView,
  PageTabs,
  SetSetting,
  ShowWorkbench,
  WORKBENCH_VIEW,
} from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model
type Json = any;

const RT = "ann/files";
const NOTE = "resource://notes/a.md";
const RICH = "org.statewalker.portable-text/editor";

async function start() {
  const h = localHost(catalog);
  const token = await h.login("ann");
  const run = (command: { id: string }, args: object, caller?: string) =>
    h.api("runtime", RT, "run", command.id, args, caller) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "ann",
    application: "org.statewalker.app.files",
  });
  await run(WriteFile, { uri: NOTE, text: "# A\n" });
  const page = async (id: string) => {
    const tab = new Subscriber(id, await h.connectWith(token, RT));
    await run(ShowWorkbench, {});
    await tab.until(() => tab.surfaces().includes(WORKBENCH_VIEW));
    return tab;
  };
  return { run, token, page };
}
const own = (tab: Subscriber) => tab.model(dialogsView("ann")) as Json;

test("a file opens on the page that asked; on every page of its member when none did", async () => {
  const { run, token, page } = await start();
  const one = await page("page-1");
  const open = { command: OpenResource.id, args: { uri: NOTE } };
  await one.act(WORKBENCH_VIEW, "run", open);
  await one.until(() => own(one)?.focus);
  expect(own(one).focus).toMatchObject({ id: `editor:${NOTE}`, page: "page-1" });
  // an agent's call, or a script's, as ann
  const before = own(one).focus.n;
  await run(OpenResource, { uri: NOTE }, token);
  await one.until(() => own(one).focus.n > before);
  expect(own(one).focus.page).toBeUndefined();
  // nobody else is told
  expect((one.model(WORKBENCH_VIEW) as Json).focus).toBeFalsy();
  // opened and not brought to the front: a page that shows it itself
  const last = own(one).focus.n;
  await run(OpenResource, { uri: NOTE, focus: false }, token);
  await run(OpenResource, { uri: "resource://notes/a.md", focus: false }, token);
  expect(own(one).focus.n).toBe(last);
}, 60_000);

test("a renamed file's tab is told where it went, before its old editor closes", async () => {
  const { run, token, page } = await start();
  const tab = await page("page-1");
  await run(SetSetting, { key: "system.files/markdown-editor", value: RICH, scope: "workspace" });
  const { surfaceId } = await run(OpenResource, { uri: NOTE }, token);
  const { surfaceId: other } = await run(
    OpenResource,
    { uri: NOTE, editor: "system.files/text-editor" },
    token,
  );
  await run(PageTabs, { page: "page-1", open: [surfaceId, other] }, token);
  await tab.until(() => tab.surfaces().includes(other));
  await run(Rename, { uri: NOTE, name: "b.md" }, token);
  const moved = "editor:resource://notes/b.md";
  await tab.until(() => !tab.surfaces().includes(surfaceId) && !tab.surfaces().includes(other));
  expect(own(tab).moves).toMatchObject([
    { from: surfaceId, to: moved },
    { from: other, to: `${moved}#system.files/text-editor` },
  ]);
  // in the editors they were open in
  const body = (id: string) => tab.components(id).find((c) => c.id === "body")?.component;
  await tab.until(() => body(moved));
  expect(body(moved)).toBe("RichTextEditor");
}, 60_000);

test("what was typed is saved as the last page to show a file closes it", async () => {
  const { run, token, page } = await start();
  const one = await page("page-1");
  const two = await page("page-2");
  const { surfaceId } = await run(OpenResource, { uri: NOTE }, token);
  await run(PageTabs, { page: "page-1", open: [surfaceId] }, token);
  await run(PageTabs, { page: "page-2", open: [surfaceId] }, token);
  await one.until(() => one.surfaces().includes(surfaceId));
  expect((await run(PageTabs, { page: "page-1", open: [] }, token)).unused).toEqual([]);
  await two.until(() => two.surfaces().includes(surfaceId));
  await two.write(surfaceId, "/text", "# A\n\ntyped\n");
  expect((await run(PageTabs, { page: "page-2", open: [] }, token)).unused).toEqual([surfaceId]);
  await two.act(surfaceId, "close");
  expect((await run(ReadFile, { uri: NOTE })).text).toBe("# A\n\ntyped\n");
}, 60_000);
