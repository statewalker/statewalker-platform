// The data apps/files (statewalker-platform's old files app, replaced by filesApp) left in this
// browser, carried into filesApp on the page's first start at the same origin (apps/files was
// served at http://127.0.0.1:4173: `node scripts/run.ts serve browser 4173` finds its data).
// statewalker-root#827.
//
//   apps/files kept                                       filesApp gets
//   OPFS org.statewalker.fragment-files/ (before the      a copy in pm-page-browser/, mounted as
//     rename: org.statewalker.files/), Browser Storage      `browser` (file:///browser/a.md is
//                                                           now resource://browser/a.md)
//   localStorage org.statewalker.apps.files:              SetSetting, User scope:
//     settings/org.statewalker.fragment-files               system.explorer/showHidden, foldersFirst;
//       showHidden, foldersFirst, confirmDelete,            system.files/confirmDelete,
//       editor.markdown, editor.associations                markdownEditor, associations (editor
//                                                           ids renamed); defaultStorage dropped
//                                                           (no memory storage here)
//     l10n/locale                                         SetLanguage, User scope
//     settings/org.statewalker.fragment-s3 connections    AddConnection each, which asks the secret
//                                                           key: apps/files' vault (another format,
//                                                           its own password) is not read
//
// Not carried: the workbench layouts (they name file:// URIs and the old views) and the vault. The
// old data is left as it was; a mark (`MIGRATED`, with the report) makes this run once. Each step
// that fails is reported, and the others still run.

import { Mount } from "../fragments/system.files/api.ts";
import { AddConnection } from "../fragments/system.s3/api.ts";
import { SetLanguage, SetSetting } from "../fragments/system.workbench/api.ts";

/** apps/files' profile in localStorage: its application id and `:`. */
export const OLD_PREFIX = "org.statewalker.apps.files:";
/** Set once the data was carried over: the report, as JSON. */
export const MIGRATED = `${OLD_PREFIX}migrated-to/org.statewalker.app.files`;
const OLD_FOLDERS = ["org.statewalker.fragment-files", "org.statewalker.files"];
/** Where filesApp's `page-opfs` storage `browser` keeps its files (web/page-storages.ts). */
const TARGET = "pm-page-browser";

const EDITORS: Record<string, string> = {
  markdown: "org.statewalker.markdown/editor",
  "markdown-preview": "org.statewalker.markdown/editor",
  "portable-text": "org.statewalker.portable-text/editor",
  text: "system.files/text-editor",
  image: "org.statewalker.image/viewer",
};

// The parts of OPFS and localStorage used here (a test gives its own).
interface FileLike {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<Blob>;
  createWritable(): Promise<{
    write(data: Blob | Uint8Array | ArrayBuffer): Promise<void>;
    close(): Promise<void>;
  }>;
}
export interface DirectoryLike {
  readonly kind: "directory";
  readonly name: string;
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirectoryLike>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<FileLike>;
  values(): AsyncIterable<DirectoryLike | FileLike>;
}
interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface Report {
  at: string;
  /** Files copied into the `browser` storage. */
  files: number;
  /** Files the target already had, kept as they were (paths). */
  kept: string[];
  /** The S3 connections added again (ids). */
  s3: string[];
  /** Old values with no place in filesApp. */
  dropped: string[];
  /** Steps that failed: `<command> <what>: <error>`. */
  failed: string[];
}

type Run = (command: { id: string }, args: object) => Promise<unknown>;

const json = (storage: StorageLike, key: string): unknown => {
  const text = storage.getItem(key);
  if (text === null) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

async function child(dir: DirectoryLike, name: string): Promise<DirectoryLike | undefined> {
  try {
    return await dir.getDirectoryHandle(name);
  } catch {
    return undefined;
  }
}

async function exists(dir: DirectoryLike, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

/** Copies `from` into `to`, keeping what `to` already has. */
async function copy(from: DirectoryLike, to: DirectoryLike, report: Report, path = "") {
  for await (const entry of from.values()) {
    const at = `${path}${entry.name}`;
    if (entry.kind === "directory") {
      await copy(
        entry,
        await to.getDirectoryHandle(entry.name, { create: true }),
        report,
        `${at}/`,
      );
    } else if (await exists(to, entry.name)) {
      report.kept.push(at);
    } else {
      const out = await (await to.getFileHandle(entry.name, { create: true })).createWritable();
      await out.write(await entry.getFile());
      await out.close();
      report.files++;
    }
  }
}

/** apps/files' settings as filesApp's (key, value), only those changed from apps/files' defaults. */
function settingsOf(old: Record<string, unknown>, report: Report): [string, unknown][] {
  const out: [string, unknown][] = [];
  if (old.showHidden === true) out.push(["system.explorer/showHidden", true]);
  if (old.foldersFirst === false) out.push(["system.explorer/foldersFirst", false]);
  if (old.confirmDelete === false) out.push(["system.files/confirmDelete", false]);
  const markdown = old["editor.markdown"];
  if (typeof markdown === "string" && markdown !== "markdown") {
    if (EDITORS[markdown]) out.push(["system.files/markdownEditor", EDITORS[markdown]]);
    else report.dropped.push(`editor.markdown: ${markdown}`);
  }
  const associations = String(old["editor.associations"] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const kept: string[] = [];
  for (const pair of associations) {
    const [pattern, editor] = pair.split("=").map((s) => s.trim());
    const id = editor ? EDITORS[editor] : undefined;
    if (pattern && id) kept.push(`${pattern}=${id}`);
    else report.dropped.push(`editor.associations: ${pair}`);
  }
  if (kept.length) out.push(["system.files/associations", kept.join(", ")]);
  if (old.defaultStorage !== undefined && old.defaultStorage !== "browser")
    report.dropped.push(`defaultStorage: ${String(old.defaultStorage)}`);
  return out;
}

const S3_FIELDS = [
  "id",
  "title",
  "endpoint",
  "region",
  "bucket",
  "prefix",
  "pathStyle",
  "accessKeyId",
] as const;

/**
 * Carries apps/files' data in this browser into filesApp through `run` (the runtime's commands,
 * a page connected to answer their dialogs). Returns the report, or undefined when there is
 * nothing of apps/files here or it was carried over before.
 */
export async function migrateFilesAppData(o: {
  storage: StorageLike;
  opfs?: DirectoryLike;
  run: Run;
}): Promise<Report | undefined> {
  const { storage, opfs, run } = o;
  if (storage.getItem(MIGRATED) !== null) return undefined;
  let folder: DirectoryLike | undefined;
  for (const name of OLD_FOLDERS) if (opfs && !folder) folder = await child(opfs, name);
  const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "");
  if (!folder && !keys.some((k) => k.startsWith(OLD_PREFIX))) return undefined;

  const report: Report = {
    at: new Date().toISOString(),
    files: 0,
    kept: [],
    s3: [],
    dropped: [],
    failed: [],
  };
  const step = async (what: string, command: { id: string }, args: object) => {
    try {
      const result = (await run(command, args)) as { cancelled?: boolean } | undefined;
      if (result?.cancelled) throw new Error("cancelled");
      return true;
    } catch (error) {
      report.failed.push(`${command.id} ${what}: ${(error as Error).message}`);
      return false;
    }
  };

  if (folder && opfs) {
    try {
      await copy(folder, await opfs.getDirectoryHandle(TARGET, { create: true }), report);
    } catch (error) {
      report.failed.push(`copy ${folder.name}: ${(error as Error).message}`);
    }
    await step("browser", Mount, {
      name: "browser",
      backend: "page-opfs",
      root: "browser",
      title: "Browser Storage",
    });
  }

  const files = json(storage, `${OLD_PREFIX}settings/org.statewalker.fragment-files`);
  if (files && typeof files === "object")
    for (const [key, value] of settingsOf(files as Record<string, unknown>, report))
      await step(key, SetSetting, { key, value, scope: "user" });

  const locale = json(storage, `${OLD_PREFIX}l10n/locale`);
  if (typeof locale === "string" && locale)
    await step(locale, SetLanguage, { locale, scope: "user" });

  const s3 = json(storage, `${OLD_PREFIX}settings/org.statewalker.fragment-s3`) as
    | { connections?: unknown }
    | undefined;
  let connections: Record<string, unknown>[] = [];
  try {
    const parsed = JSON.parse(String(s3?.connections ?? "[]"));
    if (Array.isArray(parsed)) connections = parsed;
  } catch {
    report.dropped.push("S3 connections: not JSON");
  }
  for (const c of connections) {
    const args = Object.fromEntries(S3_FIELDS.filter((f) => f in c).map((f) => [f, c[f]]));
    if (await step(String(c.id), AddConnection, args)) report.s3.push(String(c.id));
  }

  storage.setItem(MIGRATED, JSON.stringify(report));
  return report;
}
