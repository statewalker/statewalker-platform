// The data apps/files left in a browser, carried into filesApp by the page on its first start at
// the same origin (src/files-app-data.ts, statewalker-root#827; from apps/platform-model, statewalker-platform#338): the Browser Storage's files (its
// OPFS folder) into a page storage mounted as `browser`, its settings into the platform's, its
// S3 connections re-added (their secret keys asked again: apps/files' vault is not readable
// here). The old data stays where it was; each part is marked once done.

import { Mount } from "@statewalker/system.files/api";
import { SetLanguage, SetSetting } from "@statewalker/system.workbench/api";
import { describe, expect, test } from "vitest";
import { AddConnection } from "../src/api.js";
import {
  type DirectoryLike,
  MIGRATED,
  migrateFilesAppData,
  OLD_PREFIX,
} from "../src/files-app-data.js";

// ---- an in-memory OPFS ----------------------------------------------------------------------
class File {
  readonly kind = "file" as const;
  readonly name: string;
  data = new Uint8Array();
  constructor(name: string) {
    this.name = name;
  }
  async getFile() {
    return new Blob([this.data]);
  }
  async createWritable() {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    return {
      write: async (chunk: Blob | Uint8Array | ArrayBuffer) => {
        chunks.push(
          chunk instanceof Blob
            ? new Uint8Array(await chunk.arrayBuffer())
            : new Uint8Array(chunk as ArrayBuffer),
        );
      },
      close: async () => {
        this.data = new Uint8Array(await new Blob(chunks).arrayBuffer());
      },
    };
  }
}
class Dir implements DirectoryLike {
  readonly kind = "directory" as const;
  readonly children = new Map<string, Dir | File>();
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  async getDirectoryHandle(name: string, o?: { create?: boolean }) {
    let d = this.children.get(name);
    if (!d && o?.create) {
      d = new Dir(name);
      this.children.set(name, d);
    }
    if (!(d instanceof Dir)) throw new DOMException(`no ${name}`, "NotFoundError");
    return d;
  }
  async getFileHandle(name: string, o?: { create?: boolean }) {
    let f = this.children.get(name);
    if (!f && o?.create) {
      f = new File(name);
      this.children.set(name, f);
    }
    if (!(f instanceof File)) throw new DOMException(`no ${name}`, "NotFoundError");
    return f;
  }
  async *values() {
    yield* this.children.values();
  }
}
const put = async (dir: Dir, path: string, text: string) => {
  const parts = path.split("/").filter(Boolean);
  let d = dir;
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
  (await d.getFileHandle(parts.at(-1) as string, { create: true })).data = new TextEncoder().encode(
    text,
  );
};
const text = async (dir: Dir, path: string) => {
  const parts = path.split("/").filter(Boolean);
  let d = dir;
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
  return (await (await d.getFileHandle(parts.at(-1) as string)).getFile()).text();
};

// ---- localStorage ---------------------------------------------------------------------------
const storage = (entries: Record<string, unknown> = {}) => {
  const items = new Map(Object.entries(entries).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    items,
    get length() {
      return items.size;
    },
    key: (i: number) => [...items.keys()][i] ?? null,
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, String(v)),
  };
};

const runner = () => {
  const calls: [string, object][] = [];
  return {
    calls,
    run: async (command: { id: string }, args: object) => {
      calls.push([command.id, args]);
      return {};
    },
  };
};

// system.settings' stored form (fragments/system.settings/src/settings.ts, `write`)
const stored = (values: Record<string, unknown>) => ({ version: 1, values });
const OLD_FILES = `${OLD_PREFIX}settings/org.statewalker.fragment-files`;
/** A start after one that chose the storage `browser` and was cut short in its copy. */
const retrying = () => storage({ [MIGRATED]: { target: "browser" } });
const OLD_S3 = `${OLD_PREFIX}settings/org.statewalker.fragment-s3`;

describe("apps/files' data, carried into filesApp", () => {
  test("nothing of apps/files here: nothing done, nothing marked", async () => {
    const s = storage({ "other:key": 1 });
    const opfs = new Dir("");
    const r = runner();
    expect(await migrateFilesAppData({ storage: s, opfs, run: r.run })).toBeUndefined();
    expect(r.calls).toEqual([]);
    expect(s.items.has(MIGRATED)).toBe(false);
  });

  test("the Browser Storage's files are copied into a page storage mounted as `browser`", async () => {
    const opfs = new Dir("");
    const old = await opfs.getDirectoryHandle("org.statewalker.fragment-files", { create: true });
    await put(old, "welcome.md", "# Welcome\n");
    await put(old, "notes/ideas.md", "# Ideas\n");
    await put(old, "media/empty.txt", "");
    const s = storage();
    const r = runner();
    const report = await migrateFilesAppData({ storage: s, opfs, run: r.run });
    const target = await opfs.getDirectoryHandle("pm-page-browser");
    expect(await text(target, "welcome.md")).toBe("# Welcome\n");
    expect(await text(target, "notes/ideas.md")).toBe("# Ideas\n");
    expect(await text(target, "media/empty.txt")).toBe("");
    expect(r.calls).toContainEqual([
      Mount.id,
      { name: "browser", backend: "page-opfs", root: "browser", title: "Browser Storage" },
    ]);
    expect(report?.files).toBe(3);
    // the old folder is kept
    expect(await text(old, "welcome.md")).toBe("# Welcome\n");
    expect(JSON.parse(s.getItem(MIGRATED) ?? "null")).toMatchObject({
      mounted: "browser",
      files: true,
      report: { files: 3 },
    });
  });

  test("the folder's name before the fragment rename (org.statewalker.files) is read too", async () => {
    const opfs = new Dir("");
    await put(
      await opfs.getDirectoryHandle("org.statewalker.files", { create: true }),
      "a.md",
      "A",
    );
    const r = runner();
    await migrateFilesAppData({ storage: storage(), opfs, run: r.run });
    expect(await text(await opfs.getDirectoryHandle("pm-page-browser"), "a.md")).toBe("A");
  });

  test("a file already in the target is kept, not overwritten, and reported", async () => {
    const opfs = new Dir("");
    await put(
      await opfs.getDirectoryHandle("org.statewalker.fragment-files", { create: true }),
      "a.md",
      "old",
    );
    await put(await opfs.getDirectoryHandle("pm-page-browser", { create: true }), "a.md", "new");
    const report = await migrateFilesAppData({ storage: retrying(), opfs, run: runner().run });
    expect(await text(await opfs.getDirectoryHandle("pm-page-browser"), "a.md")).toBe("new");
    expect(report?.kept).toEqual(["a.md"]);
  });

  test("the settings move to the platform's keys and editor ids, for the user", async () => {
    const s = storage({
      [OLD_FILES]: stored({
        showHidden: true,
        foldersFirst: false,
        confirmDelete: false,
        defaultStorage: "memory",
        "editor.markdown": "portable-text",
        "editor.associations": "*.txt=markdown, image/*=image, *.json=text, *.md=markdown-preview",
      }),
      [`${OLD_PREFIX}l10n/locale`]: "fr",
    });
    const r = runner();
    await migrateFilesAppData({ storage: s, opfs: new Dir(""), run: r.run });
    const set = r.calls.filter(([id]) => id === SetSetting.id).map(([, a]) => a);
    expect(set).toEqual([
      { key: "system.explorer/show-hidden", value: true, scope: "user" },
      { key: "system.explorer/folders-first", value: false, scope: "user" },
      { key: "system.files/confirm-delete", value: false, scope: "user" },
      {
        key: "system.files/markdown-editor",
        value: "org.statewalker.portable-text/editor",
        scope: "user",
      },
      {
        key: "system.files/associations",
        value:
          "*.txt=org.statewalker.markdown/editor, image/*=org.statewalker.image/viewer, *.json=system.files/text-editor, *.md=org.statewalker.markdown/editor",
        scope: "user",
      },
    ]);
    expect(r.calls).toContainEqual([SetLanguage.id, { locale: "fr", scope: "user" }]);
  });

  test("an association to an editor filesApp lacks is dropped; defaults are not written", async () => {
    const s = storage({
      [OLD_FILES]: stored({
        foldersFirst: true,
        "editor.markdown": "markdown",
        "editor.associations": "*.x=nope",
      }),
    });
    const r = runner();
    const report = await migrateFilesAppData({ storage: s, opfs: new Dir(""), run: r.run });
    expect(r.calls).toEqual([]);
    expect(report?.dropped).toEqual(["editor.associations: *.x=nope"]);
  });

  test("each S3 connection is added again; its secret key is asked, apps/files' vault is not read", async () => {
    const connection = {
      id: "team",
      title: "Team bucket",
      endpoint: "https://s3.example.com",
      region: "eu-west-1",
      bucket: "docs",
      prefix: "shared/",
      pathStyle: true,
      accessKeyId: "AKIA1",
    };
    const s = storage({ [OLD_S3]: stored({ connections: JSON.stringify([connection]) }) });
    const r = runner();
    const report = await migrateFilesAppData({ storage: s, opfs: new Dir(""), run: r.run });
    expect(r.calls).toEqual([[AddConnection.id, connection]]);
    expect(report?.s3).toEqual(["team"]);
  });

  test("settings stored under the id before the fragment rename are read too", async () => {
    const s = storage({
      [`${OLD_PREFIX}settings/org.statewalker.files`]: stored({ confirmDelete: false }),
    });
    const r = runner();
    await migrateFilesAppData({ storage: s, opfs: new Dir(""), run: r.run });
    expect(r.calls).toEqual([
      [SetSetting.id, { key: "system.files/confirm-delete", value: false, scope: "user" }],
    ]);
  });

  test("each part is marked once it is done: a part that failed runs again, the others do not", async () => {
    const s = storage({
      [`${OLD_PREFIX}l10n/locale`]: "de",
      [OLD_S3]: stored({ connections: '[{"id":"x"},{"id":"y"}]' }),
    });
    let down = true;
    const calls: string[] = [];
    const run = async (command: { id: string }, args: object) => {
      calls.push(`${command.id} ${JSON.stringify(args)}`);
      if (command.id === AddConnection.id && (args as { id: string }).id === "x" && down)
        throw new Error("unavailable");
      // the person cancels y's dialog: decided, not asked again
      if (command.id === AddConnection.id && (args as { id: string }).id === "y")
        return { cancelled: true };
      return {};
    };
    const first = await migrateFilesAppData({ storage: s, opfs: new Dir(""), run });
    expect(first?.failed).toEqual([`${AddConnection.id} x: unavailable`]);
    expect(first?.declined).toEqual(["y"]);
    down = false;
    calls.length = 0;
    const second = await migrateFilesAppData({ storage: s, opfs: new Dir(""), run });
    expect(calls).toEqual([`${AddConnection.id} {"id":"x"}`]);
    expect(second?.s3).toEqual(["x"]);
    calls.length = 0;
    expect(await migrateFilesAppData({ storage: s, opfs: new Dir(""), run })).toBeUndefined();
    expect(calls).toEqual([]);
  });

  test("with no OPFS the files wait for a start that has it", async () => {
    const s = storage({ [`${OLD_PREFIX}l10n/locale`]: "fr" });
    const r = runner();
    await migrateFilesAppData({ storage: s, run: r.run });
    const opfs = new Dir("");
    await put(
      await opfs.getDirectoryHandle("org.statewalker.fragment-files", { create: true }),
      "a.md",
      "A",
    );
    r.calls.length = 0;
    const report = await migrateFilesAppData({ storage: s, opfs, run: r.run });
    expect(report?.files).toBe(1);
    expect(r.calls.map(([id]) => id)).toEqual([Mount.id]);
  });

  test("a project named `browser` already there: the storage takes a free name", async () => {
    const opfs = new Dir("");
    await put(
      await opfs.getDirectoryHandle("org.statewalker.fragment-files", { create: true }),
      "a.md",
      "A",
    );
    const r = runner();
    await migrateFilesAppData({
      storage: storage(),
      opfs,
      run: r.run,
      taken: async () => ["notes", "browser"],
    });
    expect(r.calls).toContainEqual([
      Mount.id,
      { name: "browser-2", backend: "page-opfs", root: "browser-2", title: "Browser Storage" },
    ]);
    expect(await text(await opfs.getDirectoryHandle("pm-page-browser-2"), "a.md")).toBe("A");
  });

  test("an entry of the other kind in the target is kept; the copy goes on", async () => {
    const opfs = new Dir("");
    const old = await opfs.getDirectoryHandle("org.statewalker.fragment-files", { create: true });
    await put(old, "x", "a file");
    await put(old, "y.md", "Y");
    await (await opfs.getDirectoryHandle("pm-page-browser", { create: true })).getDirectoryHandle(
      "x",
      { create: true },
    );
    const report = await migrateFilesAppData({ storage: retrying(), opfs, run: runner().run });
    expect(report?.kept).toEqual(["x"]);
    expect(report?.failed).toEqual([]);
    expect(await text(await opfs.getDirectoryHandle("pm-page-browser"), "y.md")).toBe("Y");
  });
  test("each mark is kept as it is made: a start cut short after the mount mounts nothing twice", async () => {
    const opfs = new Dir("");
    await put(
      await opfs.getDirectoryHandle("org.statewalker.fragment-files", { create: true }),
      "a.md",
      "A",
    );
    const s = storage({ [OLD_S3]: stored({ connections: '[{"id":"x"}]' }) });
    const calls: string[] = [];
    // the tab is closed while the S3 dialog is open: the run never ends
    let asked: () => void = () => {};
    const dialog = new Promise<void>((r) => {
      asked = r;
    });
    const cut = (command: { id: string }) => {
      calls.push(command.id);
      if (command.id === AddConnection.id) {
        asked();
        return new Promise<never>(() => {}); // never answered
      }
      return Promise.resolve({});
    };
    void migrateFilesAppData({ storage: s, opfs, run: cut });
    await dialog;
    expect(JSON.parse(s.getItem(MIGRATED) ?? "{}")).toMatchObject({
      mounted: "browser",
      files: true,
    });
    calls.length = 0;
    const r = runner();
    await migrateFilesAppData({ storage: s, opfs, run: r.run, taken: async () => ["browser"] });
    expect(r.calls.map(([id]) => id)).toEqual([AddConnection.id]);
  });

  test("an S3 connection already there (s3-<id>) counts as added: no dialog", async () => {
    const s = storage({ [OLD_S3]: stored({ connections: '[{"id":"team"}]' }) });
    const r = runner();
    const report = await migrateFilesAppData({
      storage: s,
      opfs: new Dir(""),
      run: r.run,
      taken: async () => ["s3-team"],
    });
    expect(r.calls).toEqual([]);
    expect(JSON.parse(s.getItem(MIGRATED) ?? "{}").s3).toEqual({ team: "added" });
    expect(report).toBeUndefined();
  });

  test("a free name skips a storage folder left in OPFS", async () => {
    const opfs = new Dir("");
    await put(
      await opfs.getDirectoryHandle("org.statewalker.fragment-files", { create: true }),
      "a.md",
      "A",
    );
    await put(await opfs.getDirectoryHandle("pm-page-browser", { create: true }), "other.md", "O");
    const r = runner();
    await migrateFilesAppData({ storage: storage(), opfs, run: r.run, taken: async () => [] });
    expect(r.calls).toContainEqual([
      Mount.id,
      { name: "browser-2", backend: "page-opfs", root: "browser-2", title: "Browser Storage" },
    ]);
  });
});
