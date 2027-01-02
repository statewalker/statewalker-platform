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
import { expect, test, vi } from "vitest";
import { Refresh, Reveal, ShowExplorer } from "../src/api.js";
import explorer from "../src/index.js";
import { Listings } from "../src/listings.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

/** The folders listed since last looked at. */
const listed: string[] = [];
let far: FilesApi | undefined;
/** What a listing waits for before it starts. */
let slow: Promise<unknown> | undefined;
registerFilesBackend("far", async (_, storage) => {
  far ??= await openFiles({ backend: "memory", root: "far" }, storage);
  const files = far;
  return new Proxy(files, {
    get(_target, key) {
      if (key === "list")
        return (path: string, options?: ListOptions) => {
          if (!options?.recursive) listed.push(path);
          const before = slow;
          return (async function* () {
            await before;
            yield* files.list(path, options);
          })();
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

async function setup() {
  far = undefined;
  listed.length = 0;
  const app = await testApplication(
    [l10n, workbench, withServer(filesRuntime, filesServer), explorer, kinds],
    { owner: "alice" },
  );
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  return { app, run };
}

test("a storage that is slow to list keeps no click waiting", async () => {
  const { app, run } = await setup();
  await run(WriteFile, { uri: "resource://notes/one.md", text: "1" });
  await run(MountStorage, { type: "far", values: {}, title: "Big", mountPoint: "big" });
  await run(WriteFile, { uri: "resource://big/slow/a.txt", text: "a" });
  const tab = new Subscriber("tab", await app.connect());
  await run(ShowExplorer);
  const names = () => (tab.model("explorer")?.rows ?? []).map((r: Json) => r.name);
  const click = (uri: string, kind: string) => tab.act("explorer", "click", { uri, kind });
  await tab.until(() => names().includes("slow") && names().includes("one.md"));

  let answer = () => {};
  const hangs = () => {
    slow = new Promise<void>((done) => {
      answer = done;
    });
  };
  // a folder opened for the first time says that it loads, and the next click is taken
  hangs();
  await click("resource://big/slow", "directory");
  await tab.until(() => names().includes("Loading…"));
  await click("resource://notes/one.md", "file");
  await tab.until(() => tab.model("explorer").selected === "resource://notes/one.md");
  expect(names()).toContain("Loading…");
  answer();
  await tab.until(() => names().includes("a.txt"));
  expect(names()).not.toContain("Loading…");

  // one listed before keeps what it showed until the storage answers
  hangs();
  await run(WriteFile, { uri: "resource://big/slow/b.txt", text: "b" });
  await click("resource://notes", "mount");
  await tab.until(() => !names().includes("one.md"));
  expect(names()).toContain("a.txt");
  expect(names()).not.toContain("b.txt");
  answer();
  await tab.until(() => names().includes("b.txt"));
  slow = undefined;
}, 30_000);

test("a folder is listed again only when something in it changed", async () => {
  const { app, run } = await setup();
  await run(WriteFile, { uri: "resource://notes/one.md", text: "1" });
  await run(MountStorage, { type: "far", values: {}, title: "Big", mountPoint: "big" });
  for (const name of ["a.txt", "b.txt", "sub/c.txt", "sub/d.txt"])
    await run(WriteFile, { uri: `resource://big/${name}`, text: name });
  const tab = new Subscriber("tab", await app.connect());
  await run(ShowExplorer);
  const row = (name: string) =>
    (tab.model("explorer")?.rows ?? []).find((r: Json) => r.name === name);
  const selected = (uri: string) => tab.model("explorer")?.selected === uri;
  const click = (uri: string) => tab.act("explorer", "click", { uri, kind: "file" });
  const since = () => listed.splice(0);

  // a file in a subfolder: both folders are listed, and its breadcrumb reads the same listings
  await run(Reveal, { uri: "resource://big/sub/c.txt" });
  await tab.until(() => row("c.txt") && selected("resource://big/sub/c.txt"));
  await tab.until(() => tab.model("explorer")?.crumbs?.length === 2);
  expect(new Set(since())).toEqual(new Set(["/", "/sub"]));

  // clicks, and a change in another storage, list nothing
  await click("resource://big/sub/d.txt");
  await tab.until(() => selected("resource://big/sub/d.txt"));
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

/** A view of `folders`, read again whenever one arrives, as the explorer does; what it showed. */
function view(folders: Record<string, () => Promise<unknown[]>>) {
  const mount = {};
  const shown: string[] = [];
  let asks = 0;
  const show = async (only = Object.keys(folders)) => {
    const states = only.map(async (uri) => {
      const files = {
        async *list() {
          asks++;
          yield* (await folders[uri]?.()) ?? [];
        },
      };
      const at = { uri, path: "/", files, resource: { mount } } as never;
      return listings.of(at).then(
        ({ entries, loading }) => (loading ? "loading" : entries.length),
        () => "failed",
      );
    });
    shown.push((await Promise.all(states)).join(" "));
  };
  const listings = new Listings({} as never, () => void show());
  return { show, shown, asks: () => asks };
}
const after = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

test("folders too large to keep are shown, and listed once", async () => {
  vi.useFakeTimers();
  try {
    const big = (ms: number) => () => after(ms).then(() => new Array(150_000).fill({}));
    const { show, shown, asks } = view({ a: big(400), b: big(900) });
    void show();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(shown).toEqual(["loading loading", "150000 loading", "150000 150000"]);
    expect(asks()).toBe(2);
  } finally {
    vi.useRealTimers();
  }
});

test("storages that fail late are not asked again by each other's failure", async () => {
  vi.useFakeTimers();
  try {
    const dead = () => after(10_000).then(() => Promise.reject(new Error("away")));
    const { show, shown, asks } = view({ a: dead, b: dead });
    void show(["a"]);
    await vi.advanceTimersByTimeAsync(5_500);
    void show();
    await vi.advanceTimersByTimeAsync(100_000);
    expect(shown.at(-1)).toBe("failed failed");
    expect(asks()).toBe(2);
    // a look at it later does ask
    void show();
    await vi.advanceTimersByTimeAsync(100_000);
    expect(asks()).toBe(4);
  } finally {
    vi.useRealTimers();
  }
});

test("names are shown first, the sizes when they are there", async () => {
  vi.useFakeTimers();
  try {
    const file = (size?: number) => ({
      ...{ kind: "file", name: "a", path: "/a" },
      ...(size === undefined ? {} : { size, lastModified: 1 }),
    });
    let size = 5;
    const files = {
      async *list() {
        const now = size;
        await after(10_000);
        yield file(now);
      },
    };
    const entries = async function* () {
      yield file();
    };
    let arrived = 0;
    const mount = {};
    const listings = new Listings({} as never, () => arrived++);
    const at = { uri: "r", path: "/", files, entries, resource: { mount } } as never;
    expect(await listings.of(at)).toEqual({ entries: [file()] });
    await vi.advanceTimersByTimeAsync(11_000);
    expect(arrived).toBe(1);
    expect(await listings.of(at)).toEqual({ entries: [file(5)] });
    // listed again, it keeps the size it knows until the new one is there
    listings.clear();
    size = 6;
    expect(await listings.of(at)).toEqual({ entries: [file(5)] });
    await vi.advanceTimersByTimeAsync(11_000);
    expect(arrived).toBe(2);
    expect(await listings.of(at)).toEqual({ entries: [file(6)] });
  } finally {
    vi.useRealTimers();
  }
});
