// The files fragment's storage: the mounts (Browser Storage in the browser's private storage,
// OPFS through webrun-files-browser, memory when OPFS is missing or `?storage=memory` asks;
// Temporary in memory; and the mounts other fragments contribute on the `mount-types` point, ready
// or unavailable, followed live) behind one composite FilesApi, `/<mount>/<path>`, rebuilt when
// the mounts change; Browser Storage seeded when empty; the operations the commands run on it, by
// URI (across two mounts a copy or move streams the bytes from one FilesApi into the other); the
// change events the explorer follows; and what the fragment's own points and settings say.
import {
  type ClientExtension,
  type ClientSettingsValues,
  points,
  settings,
} from "@statewalker/client.core";
import {
  type ByteStream,
  childOf,
  chunksOf,
  composeFiles,
  type EditorData,
  type EntryInfo,
  type FileTypeData,
  filesError,
  isHidden,
  isMountRoot,
  isWithin,
  type MountInfo,
  MountRegistry,
  type MountTypeExtension,
  mimeTypeOf,
  mountOf,
  parentOf,
  pathOf,
  sortEntries,
  streamOf,
  uriOf,
} from "@statewalker/files.core";
import { type FilesApi, readFile } from "@statewalker/webrun-files";
import { BrowserFilesApi } from "@statewalker/webrun-files-browser";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { t, textOf } from "./i18n.js";
import { seed } from "./seed.js";

export const FILES = "org.statewalker.fragment-files";
/** The OPFS folder Browser Storage keeps its files in. */
const OPFS_FOLDER = "org.statewalker.fragment-files";

/** This fragment's settings (its page in fragment.client.jsonc). */
export const own = settings.of(FILES);

export interface FilesSettings {
  readonly showHidden: boolean;
  readonly foldersFirst: boolean;
  readonly confirmDelete: boolean;
  readonly defaultStorage: "browser" | "memory";
  /** The default editor of Markdown files (an `editors` id). */
  readonly editorMarkdown: string;
  /** `*.md=portable-text, image/*=image`: default editors by file name or MIME type. */
  readonly editorAssociations: string;
}

export function settingsOf(values: ClientSettingsValues = own.values()): FilesSettings {
  return {
    showHidden: values.showHidden === true,
    foldersFirst: values.foldersFirst !== false,
    confirmDelete: values.confirmDelete !== false,
    defaultStorage: values.defaultStorage === "memory" ? "memory" : "browser",
    editorMarkdown:
      typeof values["editor.markdown"] === "string" ? values["editor.markdown"] : "markdown",
    editorAssociations:
      typeof values["editor.associations"] === "string" ? values["editor.associations"] : "",
  };
}

/** The storages as they are now: built-in and contributed mounts behind one FilesApi. */
export interface Storage {
  readonly files: FilesApi;
  readonly mounts: readonly MountInfo[];
  /** Whether Browser Storage was empty and got the sample files. */
  readonly seeded: boolean;
}

/** The built-in mounts, opened once. */
interface Builtins {
  readonly mounts: readonly { readonly info: MountInfo; readonly files: FilesApi }[];
  readonly seeded: boolean;
}

/** The ids of the built-in mounts, which no contributed mount may take. */
export const BUILTIN_MOUNTS = ["browser", "temp"] as const;

async function opfs(): Promise<FilesApi | undefined> {
  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getDirectoryHandle(OPFS_FOLDER, { create: true });
    return new BrowserFilesApi({ rootHandle: handle });
  } catch (error) {
    console.warn("[files] no OPFS here, Browser Storage keeps its files in memory:", error);
    return undefined;
  }
}

/** Whether the page asks for memory only (`?storage=memory`). */
function memoryAsked(): boolean {
  try {
    return new URLSearchParams(location.search).get("storage") === "memory";
  } catch {
    return false;
  }
}

async function openBuiltins(): Promise<Builtins> {
  const memory = memoryAsked() || settingsOf().defaultStorage === "memory";
  const browser = (memory ? undefined : await opfs()) ?? new MemFilesApi();
  const mounts = [
    {
      info: {
        id: "browser",
        title: "Browser Storage",
        backend: browser instanceof BrowserFilesApi ? "opfs" : "memory",
        status: "ready",
      } satisfies MountInfo,
      files: browser,
    },
    {
      info: {
        id: "temp",
        title: "Temporary",
        backend: "memory",
        status: "ready",
      } satisfies MountInfo,
      files: new MemFilesApi(),
    },
  ];
  let seeded = false;
  let empty = true;
  for await (const _ of browser.list("/")) {
    empty = false;
    break;
  }
  if (empty) {
    const encoder = new TextEncoder();
    for (const [path, content] of Object.entries(seed()))
      await browser.write(path, [typeof content === "string" ? encoder.encode(content) : content]);
    seeded = true;
  }
  return { mounts, seeded };
}

/** The mounts other fragments contribute (`mount-types`), followed live. */
const contributed = new MountRegistry({ reserved: BUILTIN_MOUNTS });

let builtins: Promise<Builtins> | undefined;
let current: Storage | undefined;

/** The storage of the built-in mounts and the contributed ones as they are now. */
function compose(base: Builtins): Storage {
  const others = contributed.mounts();
  const mounts: MountInfo[] = [
    ...base.mounts.map((m) => m.info),
    ...others.map(
      (m): MountInfo => ({
        id: m.id,
        title: m.title,
        backend: m.backend ?? m.type,
        status: m.status,
        contributor: m.contributor,
        ...(m.icon ? { icon: m.icon } : {}),
        ...(m.reason ? { reason: m.reason } : {}),
      }),
    ),
  ];
  const files = composeFiles([
    ...base.mounts.map((m) => ({ id: m.info.id, files: m.files })),
    ...others.flatMap((m) => (m.files ? [{ id: m.id, files: m.files }] : [])),
  ]);
  return { files, mounts, seeded: base.seeded };
}

/** The storages now (the built-in ones opened and seeded on first use). */
export async function storage(): Promise<Storage> {
  builtins ??= openBuiltins();
  const base = await builtins;
  current ??= compose(base);
  return current;
}

type MountsListener = (mounts: readonly MountInfo[]) => void;
const mountsListeners = new Set<MountsListener>();

/** Follow the mounts (contributed ones appear, change and go). Returns a disposer. */
export function onMountsChange(listener: MountsListener): () => void {
  mountsListeners.add(listener);
  return () => {
    mountsListeners.delete(listener);
  };
}

contributed.onChange(() => {
  current = undefined;
  void storage().then(({ mounts }) => {
    for (const listener of [...mountsListeners]) listener(mounts);
    changed(uriOf("/"));
  });
});

/** Wait (a while at most) for the contributed mounts being resolved: a reload's open tabs. */
export async function contributedSettled(): Promise<void> {
  await Promise.race([contributed.settled(), new Promise((done) => setTimeout(done, 5000))]);
}

// --- Changes ---------------------------------------------------------------------------------

type ChangeListener = (folders: readonly string[]) => void;
const changeListeners = new Set<ChangeListener>();

/** Follow changes: `folders` are the URIs whose listing changed. Returns a disposer. */
export function onChange(listener: ChangeListener): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

/** Tell the explorer (and the properties view) that these folders' listings changed. */
export function changed(...folders: string[]): void {
  for (const listener of [...changeListeners]) listener(folders);
}

// --- Points ----------------------------------------------------------------------------------

let editorExtensions: readonly ClientExtension[] = [];
let fileTypeExtensions: readonly ClientExtension[] = [];
let following = false;

/** Start following the fragment's own points (once its client aspect runs this code). */
function follow(): void {
  if (following) return;
  following = true;
  points.observe(FILES, "editors", (extensions) => {
    editorExtensions = extensions;
  });
  points.observe(FILES, "file-types", (extensions) => {
    fileTypeExtensions = extensions;
  });
  // The mount types: each one's source built from its reference, its mounts kept in step.
  points.observe(FILES, "mount-types", (extensions) => {
    contributed.update(extensions as readonly MountTypeExtension[]);
  });
}

/** The editors other fragments contribute (the `editors` point), live. */
export function editors(): readonly EditorData[] {
  follow();
  // Their names in the interface language: `editors.<id>.title` in the contributor's bundles.
  return editorExtensions.map((e) => {
    const data = e.data as EditorData;
    return { ...data, title: textOf(e.contributor, `editors.${data.id}.title`, data.title) };
  });
}

/** The file types other fragments contribute (the `file-types` point), live. */
export function fileTypes(): readonly FileTypeData[] {
  follow();
  return fileTypeExtensions.map((e) => e.data as FileTypeData);
}

follow();

// --- Operations ------------------------------------------------------------------------------

/** The URI of every mount root, in order. */
export async function roots(): Promise<string[]> {
  return (await storage()).mounts.map((m) => uriOf(`/${m.id}`));
}

/**
 * A mount's title in the interface language: a built-in one's `mounts.<id>` (its English title the
 * fallback), a contributed one's as its contributor gave it.
 */
export function mountTitle(mount: MountInfo): string {
  return mount.contributor ? mount.title : t(`mounts.${mount.id}`, {}, mount.title);
}

/** The mounts now, in the Explorer's order. */
export async function mounts(): Promise<readonly MountInfo[]> {
  return (await storage()).mounts;
}

/**
 * The mount a URI is in; a `FilesError` for a URI outside every mount, and (unless `root` asks
 * only for the mount) for one in an unavailable mount. A mount not known yet is waited for while
 * the contributed mounts are still being resolved (a reload's open tabs).
 */
async function mountFor(uri: string, root = false): Promise<MountInfo> {
  const id = mountOf(uri);
  let mount = (await storage()).mounts.find((m) => m.id === id);
  if (!mount) {
    await contributedSettled();
    mount = (await storage()).mounts.find((m) => m.id === id);
  }
  if (!mount) throw filesError("no-mount", { uri }, "no mount holds {uri}");
  if (!root && mount.status !== "ready")
    throw filesError(
      "unavailable",
      { mount: mountTitle(mount), reason: mount.reason ?? "" },
      "{mount} is unavailable: {reason}",
    );
  return mount;
}

/** What is at `uri`, or undefined. `file:///` and mount roots are directories. */
export async function stat(uri: string): Promise<EntryInfo | undefined> {
  const path = pathOf(uri);
  if (path === "/") return { uri: uriOf("/"), name: "", kind: "directory", size: 0, mtime: 0 };
  const { files } = await storage();
  if (isMountRoot(uri)) {
    const mount = await mountFor(uri, true);
    return { uri: uriOf(path), name: mountTitle(mount), kind: "directory", size: 0, mtime: 0 };
  }
  await mountFor(uri);
  const stats = await files.stats(path);
  if (!stats) return undefined;
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (stats.kind === "directory")
    return { uri: uriOf(path), name, kind: "directory", size: 0, mtime: 0 };
  return {
    uri: uriOf(path),
    name,
    kind: "file",
    size: stats.size,
    mtime: stats.lastModified,
    mimeType: mimeTypeOf(name, fileTypes()),
  };
}

/** What is at `uri`; a `FilesError` when nothing is. */
export async function statOrFail(uri: string): Promise<EntryInfo> {
  const entry = await stat(uri);
  if (!entry) throw filesError("missing", { uri }, "{uri} does not exist");
  return entry;
}

/**
 * A folder's entries, in the explorer's order; hidden ones only when the setting shows them.
 * `file:///` lists the mounts.
 */
export async function list(
  uri: string,
  options: Partial<Pick<FilesSettings, "showHidden" | "foldersFirst">> = {},
): Promise<EntryInfo[]> {
  const { showHidden, foldersFirst } = { ...settingsOf(), ...options };
  const { files, mounts } = await storage();
  const path = pathOf(uri);
  if (path === "/")
    return mounts.map((m) => ({
      uri: uriOf(`/${m.id}`),
      name: mountTitle(m),
      kind: "directory",
      size: 0,
      mtime: 0,
    }));
  const entry = await statOrFail(uri);
  if (entry.kind !== "directory")
    throw filesError("not-a-folder", { uri }, "{uri} is not a folder");
  await mountFor(uri);
  const types = fileTypes();
  const entries: EntryInfo[] = [];
  for await (const info of files.list(path)) {
    if (!showHidden && isHidden(info.name)) continue;
    const child = childOf(uri, info.name);
    entries.push(
      info.kind === "directory"
        ? { uri: child, name: info.name, kind: "directory", size: 0, mtime: 0 }
        : {
            uri: child,
            name: info.name,
            kind: "file",
            size: info.size,
            mtime: info.lastModified,
            mimeType: mimeTypeOf(info.name, types),
          },
    );
  }
  return sortEntries(entries, foldersFirst);
}

/** A file's bytes; a `FilesError` when it is not a file. */
export async function readBytes(uri: string): Promise<{ entry: EntryInfo; bytes: Uint8Array }> {
  const entry = await statOrFail(uri);
  if (entry.kind !== "file") throw filesError("is-a-folder", { uri }, "{uri} is a folder");
  return { entry, bytes: await readFile((await storage()).files, pathOf(uri)) };
}

/**
 * A file as a stream of its bytes (statewalker/statewalker-root#629): chunks read from its mount
 * only as the stream is pulled, none larger than `STREAM_CHUNK`; cancelling it closes the file.
 */
export async function readStream(uri: string): Promise<{ entry: EntryInfo; stream: ByteStream }> {
  const entry = await statOrFail(uri);
  if (entry.kind !== "file") throw filesError("is-a-folder", { uri }, "{uri} is a folder");
  return { entry, stream: streamOf((await storage()).files.read(pathOf(uri))) };
}

/** Write a file (its folders made as needed); a `FilesError` on a mount root or a folder. */
export async function writeBytes(uri: string, bytes: Uint8Array): Promise<EntryInfo> {
  return writeChunks(uri, [bytes]);
}

/**
 * Write a file from a stream of its bytes, chunk by chunk as the mount takes them; a `FilesError`
 * on a mount root or a folder (the stream then cancelled).
 */
export async function writeStream(uri: string, stream: ByteStream): Promise<EntryInfo> {
  try {
    await checkWritable(uri);
  } catch (error) {
    await stream.cancel(error).catch(() => {});
    throw error;
  }
  return writeChunks(uri, chunksOf(stream), true);
}

async function checkWritable(uri: string): Promise<void> {
  if (pathOf(uri) === "/" || isMountRoot(uri))
    throw filesError("not-a-file", { uri }, "{uri} is not a file");
  await mountFor(uri);
  const existing = await stat(uri);
  if (existing?.kind === "directory") throw filesError("is-a-folder", { uri }, "{uri} is a folder");
}

async function writeChunks(
  uri: string,
  chunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array>,
  checked = false,
): Promise<EntryInfo> {
  if (!checked) await checkWritable(uri);
  await (await storage()).files.write(pathOf(uri), chunks);
  changed(parentOf(uri));
  return statOrFail(uri);
}

/** Make a folder (and its parents). */
export async function makeFolder(uri: string): Promise<void> {
  await mountFor(uri);
  if ((await stat(uri))?.kind === "file") throw filesError("is-a-file", { uri }, "{uri} is a file");
  await (await storage()).files.mkdir(pathOf(uri));
}

/** Remove a file or folder; a `FilesError` for a mount root. */
export async function removeEntry(uri: string): Promise<boolean> {
  if (pathOf(uri) === "/" || isMountRoot(uri))
    throw filesError("mount-delete", {}, "A mount's root cannot be deleted.");
  await mountFor(uri);
  return (await storage()).files.remove(pathOf(uri));
}

/** Move `from` to `to` (a free URI); a `FilesError` when it cannot. */
export async function moveEntry(from: string, to: string): Promise<void> {
  if (isMountRoot(from)) throw filesError("mount-move", {}, "A mount's root cannot be moved.");
  if (isWithin(to, from))
    throw filesError("move-into-itself", {}, "A folder cannot be moved into itself.");
  await mountFor(from);
  await mountFor(to);
  if (await stat(to)) throw filesError("exists", { uri: to }, "{uri} exists already");
  const moved = await (await storage()).files.move(pathOf(from), pathOf(to));
  if (!moved) throw filesError("move-failed", { from, to }, "{from} could not be moved to {to}");
}

/** Copy `from` to `to` (a free URI). */
export async function copyEntry(from: string, to: string): Promise<void> {
  if (isWithin(to, from))
    throw filesError("copy-into-itself", {}, "A folder cannot be copied into itself.");
  await mountFor(from);
  await mountFor(to);
  if (await stat(to)) throw filesError("exists", { uri: to }, "{uri} exists already");
  const copied = await (await storage()).files.copy(pathOf(from), pathOf(to));
  if (!copied) throw filesError("copy-failed", { from }, "{from} could not be copied");
}

/** The names in a folder (hidden ones too), for free names. */
export async function namesIn(folder: string): Promise<Set<string>> {
  return new Set((await list(folder, { showHidden: true })).map((e) => e.name));
}
