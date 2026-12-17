// The data apps/files (statewalker-platform's old files app, replaced by filesApp) left in this
// browser, carried into filesApp on the page's first start at the same origin (apps/files was
// served at http://127.0.0.1:4173: `node scripts/run.ts serve browser 4173` finds its data).
// statewalker-root#827. Moved from apps/platform-model's web/ into this fragment's client half,
// whose connections it re-adds (statewalker-platform#338); the files application's page calls it.
//
//   apps/files kept                                       filesApp gets
//   OPFS org.statewalker.fragment-files/ (before the      a copy in pm-page-browser/, mounted as
//     rename: org.statewalker.files/), Browser Storage      `browser` (file:///browser/a.md is
//                                                           now resource://browser/a.md), or
//                                                           browser-2, … when that name is taken
//   localStorage org.statewalker.apps.files:              SetSetting, User scope:
//     settings/org.statewalker.fragment-files (or           system.explorer/show-hidden, foldersFirst;
//       settings/org.statewalker.files), system.settings'
//       stored form { version: 1, values }
//       showHidden, foldersFirst, confirmDelete,            system.files/confirm-delete,
//       editor.markdown, editor.associations                markdown-editor, associations (editor
//                                                           ids renamed); defaultStorage dropped
//                                                           (no memory storage here)
//     l10n/locale                                         SetLanguage, User scope
//     settings/org.statewalker.fragment-s3 connections    AddConnection each, which asks the secret
//                                                           key: apps/files' vault (another format,
//                                                           its own password) is not read
//
// Not carried: the workbench layouts (they name file:// URIs and the old views) and the vault. The
// old data is left as it was. `MIGRATED` marks each part once done (the files, the settings, the
// language, each S3 connection, added or its dialog cancelled), with the last report: a part that
// failed (or the files, while this browser offers no OPFS) runs again on the next start.

import { Mount } from "@statewalker/system.files/api";
import { SetLanguage, SetSetting } from "@statewalker/system.workbench/api";
import { AddConnection } from "./api.js";

/** apps/files' profile in localStorage: its application id and `:`. */
export const OLD_PREFIX = "org.statewalker.apps.files:";
/** Set once the data was carried over: the report, as JSON. */
export const MIGRATED = `${OLD_PREFIX}migrated-to/org.statewalker.app.files`;
const OLD_FOLDERS = ["org.statewalker.fragment-files", "org.statewalker.files"];
/** Where a `page-opfs` storage keeps its files: `pm-page-<root>` (core.workbench.view-shadcn/src/page-storages.ts). */
const TARGET = "pm-page-";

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
  /** Files copied into the browser storage this time. */
  files: number;
  /** Entries the target already had (a file, or a folder of that name), kept as they were. */
  kept: string[];
  /** The S3 connections added again this time (ids). */
  s3: string[];
  /** The S3 connections whose dialog the person cancelled (ids): not asked again. */
  declined: string[];
  /** Old values with no place in filesApp. */
  dropped: string[];
  /** Steps that failed, run again on the next start: `<command> <what>: <error>`. */
  failed: string[];
}

/** What was carried over already, kept under `MIGRATED`: a part is marked once it is done. */
interface Done {
  /** The browser storage's name, chosen before the copy (a retry copies into the same folder). */
  target?: string;
  /** The browser storage's project, once mounted. */
  mounted?: string;
  files?: true;
  settings?: true;
  locale?: true;
  /** Each S3 connection's outcome. */
  s3?: Record<string, "added" | "declined">;
  /** The last run's report. */
  report?: Report;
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

/** A fragment's settings as system.settings stored them, `{ version: 1, values }`, under its id
 * or the id it had before the rename (`org.statewalker.<name>`). */
const settingsOf = (storage: StorageLike, name: string): Record<string, unknown> | undefined => {
  for (const id of [`org.statewalker.fragment-${name}`, `org.statewalker.${name}`]) {
    const stored = json(storage, `${OLD_PREFIX}settings/${id}`) as
      | { values?: Record<string, unknown> }
      | undefined;
    if (stored?.values && typeof stored.values === "object") return stored.values;
  }
  return undefined;
};

async function child(dir: DirectoryLike, name: string): Promise<DirectoryLike | undefined> {
  try {
    return await dir.getDirectoryHandle(name);
  } catch {
    return undefined;
  }
}

/** Whether `dir` has an entry `name`, of either kind. */
async function has(dir: DirectoryLike, name: string): Promise<boolean> {
  for await (const entry of dir.values()) if (entry.name === name) return true;
  return false;
}

/** Copies `from` into `to`, keeping what `to` already has; an entry that fails is reported and
 * the copy goes on. */
async function copy(from: DirectoryLike, to: DirectoryLike, report: Report, path = "") {
  for await (const entry of from.values()) {
    const at = `${path}${entry.name}`;
    try {
      if (entry.kind === "directory") {
        const target = (await has(to, entry.name))
          ? await child(to, entry.name)
          : await to.getDirectoryHandle(entry.name, { create: true });
        if (target) await copy(entry, target, report, `${at}/`);
        else report.kept.push(at); // a file of that name
      } else if (await has(to, entry.name)) {
        report.kept.push(at);
      } else {
        const out = await (await to.getFileHandle(entry.name, { create: true })).createWritable();
        await out.write(await entry.getFile());
        await out.close();
        report.files++;
      }
    } catch (error) {
      report.failed.push(`copy ${at}: ${(error as Error).message}`);
    }
  }
}

/** apps/files' settings as filesApp's (key, value), only those changed from apps/files' defaults. */
function platformSettings(old: Record<string, unknown>, report: Report): [string, unknown][] {
  const out: [string, unknown][] = [];
  if (old.showHidden === true) out.push(["system.explorer/show-hidden", true]);
  if (old.foldersFirst === false) out.push(["system.explorer/folders-first", false]);
  if (old.confirmDelete === false) out.push(["system.files/confirm-delete", false]);
  const markdown = old["editor.markdown"];
  if (typeof markdown === "string" && markdown !== "markdown") {
    if (EDITORS[markdown]) out.push(["system.files/markdown-editor", EDITORS[markdown]]);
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
 * a page connected to answer their dialogs). Each part (the files, the settings, the language,
 * each S3 connection) is marked once done; a part that failed runs again on the next start.
 * `taken` gives the names (and mount points) of the runtime's projects, so the browser storage
 * takes a free one. Returns this run's report, or undefined when there is nothing of apps/files
 * here or everything was carried over before.
 */
export async function migrateFilesAppData(o: {
  storage: StorageLike;
  opfs?: DirectoryLike;
  run: Run;
  taken?: () => Promise<string[]>;
}): Promise<Report | undefined> {
  const { storage, opfs, run } = o;
  const done = (json(storage, MIGRATED) ?? {}) as Done;
  done.s3 ??= {};

  // what apps/files left here, and is not carried over yet
  let folder: DirectoryLike | undefined;
  for (const name of OLD_FOLDERS) if (opfs && !folder) folder = await child(opfs, name);
  const files = settingsOf(storage, "files");
  const locale = json(storage, `${OLD_PREFIX}l10n/locale`);
  let connections: Record<string, unknown>[] = [];
  const s3 = settingsOf(storage, "s3");
  let s3Unreadable = false;
  try {
    const parsed = JSON.parse(String(s3?.connections ?? "[]"));
    if (Array.isArray(parsed)) connections = parsed;
  } catch {
    s3Unreadable = true;
  }
  const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "");
  const oldFolderMaybe = !opfs && !done.files; // no OPFS this time: the files wait
  if (!folder && !oldFolderMaybe && !keys.some((k) => k.startsWith(OLD_PREFIX) && k !== MIGRATED))
    return undefined;
  /** Kept at once after each mark, so a start cut short (a tab closed while a dialog asks)
   * redoes nothing done. */
  const save = () => storage.setItem(MIGRATED, JSON.stringify(done));
  // the runtime's projects: a free name for the storage; an S3 connection already there
  const taken = new Set((await o.taken?.()) ?? []);
  for (const c of connections) {
    const id = String(c.id);
    if (!done.s3[id] && taken.has(`s3-${id}`)) {
      done.s3[id] = "added";
      save();
    }
  }
  const todo = {
    files: !!folder && !done.files,
    settings: !!files && !done.settings,
    locale: typeof locale === "string" && !!locale && !done.locale,
    s3: connections.filter((c) => !done.s3?.[String(c.id)]),
  };
  if (!todo.files && !todo.settings && !todo.locale && !todo.s3.length && !s3Unreadable) {
    if (json(storage, MIGRATED) === undefined && !oldFolderMaybe) {
      storage.setItem(MIGRATED, JSON.stringify(done)); // nothing to carry: marked
    }
    return undefined;
  }

  const report: Report = {
    at: new Date().toISOString(),
    files: 0,
    kept: [],
    s3: [],
    declined: [],
    dropped: [],
    failed: [],
  };
  if (s3Unreadable && !done.report) report.dropped.push("S3 connections: not JSON");
  /** Runs a step: "ok", "declined" (a dialog cancelled) or "failed" (reported). */
  const step = async (what: string, command: { id: string }, args: object) => {
    try {
      const result = (await run(command, args)) as { cancelled?: boolean } | undefined;
      return result?.cancelled ? "declined" : "ok";
    } catch (error) {
      report.failed.push(`${command.id} ${what}: ${(error as Error).message}`);
      return "failed";
    }
  };

  if (todo.files && folder && opfs) {
    const failedBefore = report.failed.length;
    let name = done.mounted ?? done.target;
    if (!name) {
      // free as a project and as a storage folder (one left behind by an unmounted storage)
      const free = async (n: string) => !taken.has(n) && !(await has(opfs, `${TARGET}${n}`));
      name = "browser";
      for (let n = 2; !(await free(name)); n++) name = `browser-${n}`;
      done.target = name;
      save();
    }
    await copy(folder, await opfs.getDirectoryHandle(`${TARGET}${name}`, { create: true }), report);
    if (!done.mounted) {
      const mounted = await step(name, Mount, {
        name,
        backend: "page-opfs",
        root: name,
        title: "Browser Storage",
      });
      if (mounted === "ok") {
        done.mounted = name;
        save();
      }
    }
    if (done.mounted && report.failed.length === failedBefore) {
      done.files = true;
      save();
    }
  }

  if (todo.settings && files) {
    const failedBefore = report.failed.length;
    for (const [key, value] of platformSettings(files, report))
      await step(key, SetSetting, { key, value, scope: "user" });
    if (report.failed.length === failedBefore) {
      done.settings = true;
      save();
    }
  }

  if (todo.locale && typeof locale === "string") {
    if ((await step(locale, SetLanguage, { locale, scope: "user" })) !== "failed")
      done.locale = true;
    save();
  }

  for (const c of todo.s3) {
    const id = String(c.id);
    const args = Object.fromEntries(S3_FIELDS.filter((f) => f in c).map((f) => [f, c[f]]));
    const outcome = await step(id, AddConnection, args);
    if (outcome === "ok") {
      done.s3[id] = "added";
      save();
      report.s3.push(id);
    } else if (outcome === "declined") {
      done.s3[id] = "declined";
      save();
      report.declined.push(id);
    }
  }

  done.report = report;
  save();
  return report;
}
