// The data apps/files left in a browser, carried into filesApp by the page on its first start at
// the same origin (web/files-app-data.ts, statewalker-root#827): the Browser Storage's files (its
// OPFS folder) into a page storage mounted as `browser`, its settings into the platform's, its
// S3 connections re-added (their secret keys asked again: apps/files' vault is not readable
// here). The old data stays where it was; a mark makes it run once.

import { describe, expect, test } from "vitest";
import { Mount } from "../fragments/system.files/api.ts";
import { AddConnection } from "../fragments/system.s3/api.ts";
import { SetLanguage, SetSetting } from "../fragments/system.workbench/api.ts";
import {
  type DirectoryLike,
  MIGRATED,
  migrateFilesAppData,
  OLD_PREFIX,
} from "../web/files-app-data.ts";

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

const OLD_FILES = `${OLD_PREFIX}settings/org.statewalker.fragment-files`;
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
    expect(JSON.parse(s.getItem(MIGRATED) ?? "null")).toMatchObject({ files: 3 });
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
    const report = await migrateFilesAppData({ storage: storage(), opfs, run: runner().run });
    expect(await text(await opfs.getDirectoryHandle("pm-page-browser"), "a.md")).toBe("new");
    expect(report?.kept).toEqual(["a.md"]);
  });

  test("the settings move to the platform's keys and editor ids, for the user", async () => {
    const s = storage({
      [OLD_FILES]: {
        showHidden: true,
        foldersFirst: false,
        confirmDelete: false,
        defaultStorage: "memory",
        "editor.markdown": "portable-text",
        "editor.associations": "*.txt=markdown, image/*=image, *.json=text, *.md=markdown-preview",
      },
      [`${OLD_PREFIX}l10n/locale`]: "fr",
    });
    const r = runner();
    await migrateFilesAppData({ storage: s, opfs: new Dir(""), run: r.run });
    const set = r.calls.filter(([id]) => id === SetSetting.id).map(([, a]) => a);
    expect(set).toEqual([
      { key: "system.explorer/showHidden", value: true, scope: "user" },
      { key: "system.explorer/foldersFirst", value: false, scope: "user" },
      { key: "system.files/confirmDelete", value: false, scope: "user" },
      {
        key: "system.files/markdownEditor",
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
      [OLD_FILES]: {
        foldersFirst: true,
        "editor.markdown": "markdown",
        "editor.associations": "*.x=nope",
      },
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
    const s = storage({ [OLD_S3]: { connections: JSON.stringify([connection]) } });
    const r = runner();
    const report = await migrateFilesAppData({ storage: s, opfs: new Dir(""), run: r.run });
    expect(r.calls).toEqual([[AddConnection.id, connection]]);
    expect(report?.s3).toEqual(["team"]);
  });

  test("it runs once: the mark stops a second run; a failed step is reported, not fatal", async () => {
    const s = storage({
      [`${OLD_PREFIX}l10n/locale`]: "de",
      [OLD_S3]: { connections: '[{"id":"x"}]' },
    });
    const failing = {
      calls: 0,
      run: async (command: { id: string }) => {
        failing.calls++;
        if (command.id === AddConnection.id) throw new Error("cancelled");
        return {};
      },
    };
    const report = await migrateFilesAppData({ storage: s, opfs: new Dir(""), run: failing.run });
    expect(report?.failed).toEqual([`${AddConnection.id} x: cancelled`]);
    const before = failing.calls;
    expect(
      await migrateFilesAppData({ storage: s, opfs: new Dir(""), run: failing.run }),
    ).toBeUndefined();
    expect(failing.calls).toBe(before);
  });
});
