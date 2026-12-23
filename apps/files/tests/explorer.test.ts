// The explorer with a big folder, and several explorers at once: the runtime sends a window of
// the tree's rows (never the whole tree), a scroll sends another, and each explorer keeps its own
// root, open folders and selection.

import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import { connectionViewOf } from "@statewalker/core.sdk/views";
import { NewExplorer, Properties, ShowExplorer } from "@statewalker/system.explorer/api";
import { Download, Upload, WriteFile } from "@statewalker/system.files/api";
import { dialogsView, ShowWorkbench, WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
type Json = any;
const RT = "test/big";
const N = 2000;

test("a folder of 2000 files: windows of rows; a second explorer on that folder", async () => {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  for (let i = 0; i < N; i++)
    await run(WriteFile, { uri: `resource://notes/big/f${i}.txt`, text: `${i}` });
  await run(WriteFile, { uri: "resource://notes/small/a.md", text: "# A" });

  const tab = new Subscriber("tab", h.connect(RT));
  expect(await run(ShowExplorer, {})).toEqual({ surfaceId: "explorer" });
  await tab.until(() => tab.model("explorer")?.rows);
  // the project's root, then big and small (closed)
  expect(tab.model("explorer").total).toBe(3);

  await tab.act("explorer", "click", { uri: "resource://notes/big", kind: "directory" });
  await tab.until(() => tab.model("explorer").total === N + 3);
  const first = tab.model("explorer");
  expect(first.offset).toBe(0);
  expect(first.rows.length).toBe(200); // the default window, not the whole tree
  expect(first.rows[2]).toMatchObject({ uri: "resource://notes/big/f0.txt", index: 2 });
  expect(first.rows[2].icon).toBe("file-text");

  // numbers in order: f1500 is the 1502nd row (after the root and big); the scroll opens this
  // tab's own window (a connection view, statewalker/statewalker-root#909), the explorer's
  // first rows stay as every tab gets them
  await tab.act("explorer", "scroll", { start: 1500, count: 50 });
  const own = () => tab.surfaces().find((id) => connectionViewOf(id)?.of === "explorer") ?? "";
  await tab.until(() => tab.model(own())?.offset === 1500);
  const scrolled = tab.model(own());
  expect(scrolled.rows.length).toBe(50);
  expect(scrolled.rows[2]).toMatchObject({ uri: "resource://notes/big/f1500.txt", index: 1502 });
  expect(tab.model("explorer").offset).toBe(0);

  // a selection far below the window still says where it is
  await tab.act("explorer", "click", { uri: "resource://notes/small", kind: "directory" });
  await tab.until(() => tab.model("explorer").selectedIndex === N + 2);

  // a second explorer, on the big folder: its own root, its own open folders
  const { surfaceId } = await run(NewExplorer, { uri: "resource://notes/big" });
  expect(surfaceId).toBe("explorer-1");
  await tab.until(() => tab.model(surfaceId)?.rows);
  const second = tab.model(surfaceId);
  expect(second.total).toBe(N + 1);
  expect(second.rows[0]).toMatchObject({ uri: "resource://notes/big", root: true, depth: 0 });
  expect(second.labels.title).toBe("Explorer: big");

  // closing its root leaves the main explorer as it is
  await tab.act(surfaceId, "click", { uri: "resource://notes/big", kind: "directory" });
  await tab.until(() => tab.model(surfaceId).total === 1);
  expect(tab.model("explorer").total).toBe(N + 4); // small/a.md shows: small is open there
  h.sleep();
}, 120_000);

test("Upload writes the files into a folder; Download answers a file's bytes", async () => {
  const h = localHost(catalog);
  const R = "test/transfer";
  const run = (command: { id: string }, args: object) =>
    h.api("runtime", R, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", R, "create", {
    id: R,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  await run(WriteFile, { uri: "resource://notes/docs/a.md", text: "# A" });
  const bytes = btoa("\u0000ÿ\u0010");
  // a file as the place: its folder
  expect(
    await run(Upload, {
      uri: "resource://notes/docs/a.md",
      files: [
        { name: "b.bin", base64: bytes },
        { name: "c.txt", base64: btoa("hello") },
      ],
    }),
  ).toEqual({ uris: ["resource://notes/docs/b.bin", "resource://notes/docs/c.txt"] });
  expect(await run(Download, { uri: "resource://notes/docs/b.bin" })).toEqual({
    name: "b.bin",
    base64: bytes,
  });
  await expect(run(Download, { uri: "resource://notes/docs" })).rejects.toThrow(/Not a file/);
  h.sleep();
}, 60_000);

test("Properties shows the file it is given, its panel open or not, and brings it to the front", async () => {
  const h = localHost(catalog);
  const R = "test/properties";
  const run = (command: { id: string }, args: object) =>
    h.api("runtime", R, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", R, "create", {
    id: R,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  await run(WriteFile, { uri: "resource://notes/a.md", text: "# A" });
  await run(WriteFile, { uri: "resource://notes/b.txt", text: "b" });
  const tab = new Subscriber("tab", await h.connectWith(await h.login("test"), R));

  // from the page's menu, which names its page: the panel comes to the front there alone
  await run(ShowWorkbench, {});
  await tab.until(() => !!tab.model(WORKBENCH_VIEW));
  const show = (uri: string) =>
    tab.act(WORKBENCH_VIEW, "run", { command: Properties.id, args: { uri }, page: "p1" });
  const focus = () => tab.model(dialogsView("test"))?.focus;
  await show("resource://notes/a.md");
  await tab.until(() => tab.model("properties")?.uri === "resource://notes/a.md");
  await tab.until(() => focus()?.id === "properties");
  expect(focus()).toMatchObject({ page: "p1" });
  const n = focus().n;
  // already open: it follows the file named, and comes to the front again
  await show("resource://notes/b.txt");
  await tab.until(() =>
    tab.model("properties")?.lines.some((l: Json) => l.text === "Type: text/plain"),
  );
  expect(tab.model("properties").uri).toBe("resource://notes/b.txt");
  await tab.until(() => focus().n > n);
  h.sleep();
}, 60_000);
