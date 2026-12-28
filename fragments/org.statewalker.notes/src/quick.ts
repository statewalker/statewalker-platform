// The quick notes: each a Markdown file of one folder of the first project (the setting "Folder of
// the quick notes"), so the explorer, the search, links and tags see them as any other note. The
// server part keeps when each was added, and, for an application with no project, the notes
// themselves: those it kept before notes were files become files the first time there is a project.
//
// Files are read and written as the caller, whose path rules hold. Turning the kept notes into files
// is the runtime's own work.

import type { AdapterLink, Mount, Workspace } from "@statewalker/core.sdk";
import { Access, failed } from "@statewalker/core.sdk";
import { isNote } from "@statewalker/system.files/addresses";
import { ProjectFiles } from "@statewalker/system.files/api";
import { type FilesApi, tryReadText, writeText } from "@statewalker/webrun-files";
import { type Note, type NotesApi, NotesChanged } from "./api.js";
import { addressIn } from "./daily.js";
import type { server } from "./server.js";

export const NOTES_FOLDER = "notes-folder";

/** At most this many files are read: a quick look, not an archive. */
const MAX_NOTES = 500;
const MAX_NAME = 60;

/** Whether a note is a file: its id is the file's address then. */
export const isFile = (id: string) => id.startsWith("resource://");

/** A file's name for a note, without its extension: its first line, as every storage takes it. */
export function nameFor(text: string): string {
  const line = text.split("\n").find((l) => /[\p{L}\p{N}]/u.test(l)) ?? "";
  const name = [
    ...line
      .replace(/^[\s#>*+-]+(\[[ xX]\]\s)?/, "")
      // what a file system, an address or a link would read as something else
      .replace(/[\p{Cc}\\/:*?"<>|#%^[\]()`]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim(),
  ]
    .slice(0, MAX_NAME)
    .join("")
    .replace(/^[. ]+|[. ]+$/g, "")
    .trim();
  return name || "Note";
}

/** The folder of the quick notes. */
interface Folder {
  mount: Mount;
  /** In the mount: "" its root. */
  path: string;
  /** The runtime's own files, and the caller's. */
  files: FilesApi;
  own: FilesApi;
}

/** The first project; undefined where there is none, or no files. */
const firstProject = (workspace: Workspace) =>
  workspace.mounts().find((mount) => mount.get(ProjectFiles));

async function folderOf(f: AdapterLink, setting: string): Promise<Folder | undefined> {
  const first = firstProject(f.workspace);
  if (!first) return undefined;
  const { mount, path } = f.workspace.resource(addressIn(first.root, setting));
  const project = mount.require(ProjectFiles);
  return {
    mount,
    path: path.replace(/^\/+|\/+$/g, ""),
    files: project.files,
    own: f.caller ? project.as(f.caller) : project.files,
  };
}

const inFolder = ({ path }: Folder, name: string) => `${path ? `/${path}` : ""}/${name}`;
const uriIn = (folder: Folder, name: string) =>
  folder.mount.resource(inFolder(folder, name).slice(1)).uri;

/** The notes of the folder: name and time of the last change. */
async function entriesOf(folder: Folder, files: FilesApi) {
  const at = `/${folder.path}`;
  const found: { name: string; changed: number; size?: number }[] = [];
  if (folder.path && !(await files.exists(at))) return found;
  for await (const e of files.list(at)) {
    const name = e.path.split("/").pop() ?? "";
    if (e.kind === "file" && isNote(name) && !name.startsWith("."))
      found.push({ name, changed: e.lastModified ?? 0, size: e.size });
  }
  return found;
}

/** The texts read last, by address, with what tells that a file is the same since. */
const read = new WeakMap<Workspace, Map<string, { same: string; text: string }>>();
/** The text of a file that `entriesOf` found for the caller: read again only once it changed. */
async function textOf(
  folder: Folder,
  { name, changed, size }: { name: string; changed: number; size?: number },
) {
  const { workspace } = folder.mount;
  const texts = read.get(workspace) ?? new Map<string, { same: string; text: string }>();
  read.set(workspace, texts);
  const id = uriIn(folder, name);
  const same = [changed, size, workspace.version(id)].join();
  const known = texts.get(id);
  if (changed && known?.same === same) return known.text;
  // one deleted meanwhile, or that the caller may not read, is no note of theirs
  const text = (
    await tryReadText(folder.own, inFolder(folder, name)).catch(() => undefined)
  )?.trim();
  if (text === undefined) texts.delete(id);
  else texts.set(id, { same, text });
  return text;
}

/** Writes `text` in a file of its own, never over another one: answers its address. With `again`, a
 * file that already says it is the one. */
async function writeNote(folder: Folder, files: FilesApi, text: string, again = false) {
  const base = nameFor(text);
  for (let n = 1; ; n++) {
    const name = `${base}${n > 1 ? ` ${n}` : ""}.md`;
    const path = inFolder(folder, name);
    if (await folder.files.exists(path)) {
      if (again && (await tryReadText(folder.files, path))?.trim() === text) return name;
      continue;
    }
    await writeText(files, path, `${text}\n`);
    folder.mount.resource(path.slice(1)).changed();
    return name;
  }
}

/** One change of the notes at a time: two that begin alike never take the same name. */
const turns = new WeakMap<Workspace, Promise<unknown>>();
function inTurn<T>(workspace: Workspace, work: () => Promise<T>): Promise<T> {
  const done = (turns.get(workspace) ?? Promise.resolve()).then(work);
  turns.set(
    workspace,
    done.catch(() => {}),
  );
  return done;
}

export function quickNotes(f: AdapterLink<typeof server, { [NOTES_FOLDER]: string }>): NotesApi {
  const { workspace } = f;
  const { server: kept } = f.asRuntime();
  const folder = async () =>
    folderOf(f as unknown as AdapterLink, String((await f.setting(NOTES_FOLDER)) ?? "").trim());

  /** Turns the notes kept here into files, each dropped once its file is written. */
  const convert = (to: Folder) =>
    inTurn(workspace, async () => {
      for (const { id, text, at } of (await kept.kept()).notes)
        await kept.filed(id, uriIn(to, await writeNote(to, to.files, text, true)), at);
    });
  /** The folder with what was kept in it; the notes stay here, and are shown, while its storage does
   * not take them. */
  const ready = async () => {
    const to = await folder();
    if (to && (await f.server.kept()).notes.length)
      await convert(to).catch((e) =>
        console.warn("org.statewalker.notes: the notes are not files yet:", e),
      );
    return to;
  };

  return {
    async list() {
      const from = await ready();
      // asked as the caller: a stranger gets nothing
      const { notes, added } = await f.server.kept();
      if (!from) return notes;
      const files = await Promise.all(
        (await entriesOf(from, from.own)).slice(0, MAX_NOTES).map(async (entry) => {
          const id = uriIn(from, entry.name);
          const text = await textOf(from, entry);
          return text === undefined ? [] : [{ id, text, at: added[id] ?? entry.changed }];
        }),
      );
      return [...notes, ...files.flat()].sort((a, b) => a.at - b.at);
    },
    async add(text) {
      const to = await ready();
      const said = text.trim();
      if (!to) return f.server.add(said);
      return inTurn(workspace, async () => {
        const id = uriIn(to, await writeNote(to, to.own, said));
        const there = (await entriesOf(to, to.files)).map(({ name }) => uriIn(to, name));
        return { id, text: said, at: await f.server.added(id, there) };
      });
    },
    async remove(id) {
      const from = await ready();
      if (!from || !isFile(id)) return f.server.remove(id);
      const found = (await entriesOf(from, from.own)).find(({ name }) => uriIn(from, name) === id);
      if (!found) return failed("not-found", { id });
      const path = inFolder(from, found.name);
      const text = ((await tryReadText(from.own, path)) ?? "").trim();
      const at = (await f.server.kept()).added[id] ?? found.changed;
      await from.own.remove(path);
      from.mount.resource(path.slice(1)).changed();
      await f.server.gone(id);
      return { id, text, at };
    },
  };
}

/** The notes of `all` that the member `user` may see (a view of theirs loads as the runtime). */
export function seenBy(workspace: Workspace, user: string, all: Note[]): Note[] {
  let see: ((uri: string) => string) | undefined;
  try {
    see = workspace.get(Access)?.ofMember?.(user);
  } catch {
    // no longer a member, their page still open
    return [];
  }
  return see ? all.filter(({ id }) => !isFile(id) || see(id) !== "hidden") : all;
}

const watched = new WeakSet<Workspace>();
/** Announces from now on that notes may have changed when a Markdown file did, whoever changed it:
 * the open views read again, once for the changes that come together. */
export function watchNotes(workspace: Workspace): void {
  if (watched.has(workspace)) return;
  watched.add(workspace);
  let waiting = false;
  workspace.onChange((uri) => {
    if (waiting || !isNote(uri)) return;
    waiting = true;
    setTimeout(() => {
      waiting = false;
      void workspace.publish(NotesChanged, {});
    }, 100);
  });
}
