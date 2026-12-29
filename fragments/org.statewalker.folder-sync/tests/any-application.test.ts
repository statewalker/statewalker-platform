// Any application gets all of it from the fragment alone: installed while the application runs, it
// brings the icon and its box, the actions in a folder's menu and the view, and takes them away.

import { Subscriber } from "@statewalker/core.host/testing";
import { FileActionsFor, FilesInfo } from "@statewalker/system.files/api";
import { afterEach, expect, test } from "vitest";
import { ID, ListPairs, PairFolders, PairWith, ShowPairs, SyncNow } from "../src/api.js";
import { type App, start, until, without } from "./app.js";

const [A, B] = ["resource://a", "resource://b"];
let it: App;
afterEach(() => it.h.close());

const info = async (uri: string) => (await it.run(FilesInfo, { uris: [uri] })).files[0];
const actions = async (uri: string): Promise<string[]> =>
  (await it.run(FileActionsFor, { uris: [uri] })).actions.map(
    (a: { command: string }) => a.command,
  );

test("an application that does not list it gets everything by installing it", async () => {
  it = await start(["a", "b"], { app: without });
  await it.write(`${A}/docs/n.md`, "n");
  await it.write(`${B}/other/o.md`, "o");
  expect(await actions(`${A}/docs`)).not.toContain(PairWith.id);

  await it.call("install", ID);
  expect(await actions(`${A}/docs`)).toContain(PairWith.id);
  await it.run(PairFolders, { a: `${A}/docs`, b: `${B}/docs`, create: true });
  await until(async () => (await it.read(`${B}/docs/n.md`)) === "n");
  await until(async () => (await it.run(ListPairs)).pairs[0].state === "synced");
  for (const [uri, other] of [
    [`${A}/docs`, "/b/docs"],
    [`${B}/docs`, "/a/docs"],
  ] as const) {
    const [mark] = (await info(uri)).marks;
    expect(mark).toMatchObject({ icon: "arrow-left-right", lines: [{ value: other }, {}] });
    expect(await actions(uri)).toContain(SyncNow.id);
  }
  // its files' changes are followed from then on
  await it.write(`${B}/docs/n.md`, "changed");
  await until(async () => (await it.read(`${A}/docs/n.md`)) === "changed");
  const tab = new Subscriber(
    "tab",
    await it.h.connectWith(await it.h.login("alice"), "alice/sync"),
  );
  const { surfaceId } = await it.run(ShowPairs);
  await tab.until(() => tab.model(surfaceId)?.pairs?.length === 1);

  // gone with it; the pairs are there again when it comes back
  await it.call("remove", ID);
  expect((await info(`${A}/docs`))?.marks).toBeUndefined();
  expect(await actions(`${A}/docs`)).not.toContain(SyncNow.id);
  await it.call("install", ID);
  expect((await it.run(ListPairs)).pairs).toHaveLength(1);
  await it.write(`${A}/docs/n.md`, "again");
  await until(async () => (await it.read(`${B}/docs/n.md`)) === "again");
}, 60_000);
