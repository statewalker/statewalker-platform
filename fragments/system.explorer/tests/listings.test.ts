// How often the explorer asks the storages what is in a folder: once, until something in it
// changes. A storage may be far away, and a folder may hold thousands of files.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { defineFragment, provide, withServer } from "@statewalker/core.sdk";
import { openFiles, registerFilesBackend } from "@statewalker/core.sdk/files";
import filesRuntime from "@statewalker/system.files";
import { Delete, MountStorage, StorageTypes, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import type { FilesApi, ListOptions } from "@statewalker/webrun-files";
import { expect, test } from "vitest";
import { Refresh, Reveal, ShowExplorer } from "../src/api.js";
import explorer from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

/** The folders listed since last looked at. */
const listed: string[] = [];
let far: FilesApi | undefined;
registerFilesBackend("far", async (_, storage) => {
  far ??= await openFiles({ backend: "memory", root: "far" }, storage);
  const files = far;
  return new Proxy(files, {
    get(_target, key) {
      if (key === "list")
        return (path: string, options?: ListOptions) => {
          if (!options?.recursive) listed.push(path);
          return files.list(path, options);
        };
      const value = files[key as keyof FilesApi];
      return typeof value === "function" ? value.bind(files) : value;
    },
  });
});
const kind = {
  ...{ id: "far", title: "Far", icon: "cloud", backend: "far", parameters: [] },
  toSpec: () => ({ backend: "far" }),
  describe: () => "far",
};
const kinds = defineFragment({
  id: "test.far",
  contributes: [
    provide(StorageTypes, { level: "workspace", create: () => kind as never }) as never,
  ],
});

test("a folder is listed again only when something in it changed", async () => {
  const app = await testApplication(
    [l10n, workbench, withServer(filesRuntime, filesServer), explorer, kinds],
    { owner: "alice" },
  );
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  await run(WriteFile, { uri: "resource://notes/one.md", text: "1" });
  await run(MountStorage, { type: "far", values: {}, title: "Big", mountPoint: "big" });
  for (const name of ["a.txt", "b.txt", "sub/c.txt", "sub/d.txt"])
    await run(WriteFile, { uri: `resource://big/${name}`, text: name });
  const tab = new Subscriber("tab", await app.connect());
  await run(ShowExplorer);
  const row = (name: string) =>
    (tab.model("explorer")?.rows ?? []).find((r: Json) => r.name === name);
  const click = (uri: string) => tab.act("explorer", "click", { uri, kind: "file" });
  const since = () => listed.splice(0);

  // a file in a subfolder: both folders are listed, and its breadcrumb reads the same listings
  await run(Reveal, { uri: "resource://big/sub/c.txt" });
  await tab.until(() => row("c.txt")?.selected);
  await tab.until(() => tab.model("explorer")?.crumbs?.length === 2);
  expect(new Set(since())).toEqual(new Set(["/", "/sub"]));

  // clicks, and a change in another storage, list nothing
  await click("resource://big/sub/d.txt");
  await tab.until(() => row("d.txt")?.selected);
  await run(WriteFile, { uri: "resource://notes/two.md", text: "2" });
  await tab.until(() => row("two.md"));
  expect(since()).toEqual([]);

  // a change in the subfolder lists it and the folders above it; one beside it leaves it
  await run(WriteFile, { uri: "resource://big/sub/e.txt", text: "e" });
  await tab.until(() => row("e.txt"));
  expect(new Set(since())).toEqual(new Set(["/", "/sub"]));
  await run(WriteFile, { uri: "resource://big/f.txt", text: "f" });
  await tab.until(() => row("f.txt"));
  expect(since()).toEqual(["/"]);
  await run(Delete, { uris: ["resource://big/f.txt"], confirm: false });
  await tab.until(() => !row("f.txt"));
  since();

  // what changed outside shows with Refresh
  await far?.write("/sub/outside.txt", [new TextEncoder().encode("text")]);
  await run(Refresh);
  await tab.until(() => row("outside.txt"));
  expect(new Set(since())).toEqual(new Set(["/", "/sub"]));
}, 30_000);
