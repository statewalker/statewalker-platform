// The handlers of the files fragment's commands (fragment.client.jsonc's `commands`): JSON in,
// JSON out, on system.commands' bus. Those that act on "the selection" take the explorer's when no
// URI is given, so the menus, keybindings and the palette run them with no input. Editors are
// workbench view instances (system.workbench's open-view, keyed by the file's URI), re-keyed on a
// rename (update-view) and closed on a delete (close-view).
import { commands, dialogs, host, notifications } from "@statewalker/client.core";
import {
  changed,
  copyEntry,
  editors,
  FILES,
  fileTypes,
  list,
  makeFolder,
  moveEntry,
  namesIn,
  readBytes,
  removeEntry,
  roots,
  settingsOf,
  stat,
  statOrFail,
  storage,
  writeBytes,
} from "./files.js";
import {
  basenameOf,
  checkName,
  childOf,
  type EditorChoice,
  type EntryInfo,
  editorsFor,
  extensionOf,
  FilesError,
  freeName,
  fromBase64,
  isMountRoot,
  isTextType,
  isWithin,
  mimeTypeOf,
  parentOf,
  rebase,
  toBase64,
  toUri,
} from "./model.js";
import {
  collapseAll,
  entryMoved,
  expand,
  explorerState,
  refresh,
  reveal,
  select,
  setClipboard,
  startExplorer,
} from "./state.js";

export const EXPLORER_VIEW = `${FILES}/explorer`;
export const PROPERTIES_VIEW = `${FILES}/properties`;
const dialog = (id: string) => `${FILES}/${id}`;
const notification = (id: string) => `${FILES}/${id}`;

/** An error's message, with its causes (the bus wraps a handler's error as `cause`). */
export function describe(failure: unknown): string {
  const parts: string[] = [];
  for (let e: unknown = failure; e !== undefined && parts.length < 4; ) {
    const message = e instanceof Error ? e.message : String(e);
    if (!parts.includes(message)) parts.push(message);
    e = e instanceof Error ? e.cause : undefined;
  }
  return parts.join(": ");
}

/** Say that `title` failed, in the fragment's error notification (not awaited). */
export function report(title: string, failure: unknown): void {
  void notifications
    .show(notification("failed"), { title, message: describe(failure) })
    .catch(() => {});
}

// --- The workbench (system.workbench's commands) ----------------------------------------------

interface OpenedView {
  readonly id: string;
  readonly view: string;
  readonly instance?: string;
  readonly input?: unknown;
  readonly title?: string;
}

async function openView(input: {
  view: string;
  instance?: string;
  input?: unknown;
  title?: string;
}): Promise<string> {
  const { id } = await commands.call<{ id: string }>("system.workbench/open-view", input);
  return id;
}

async function openedViews(): Promise<readonly OpenedView[]> {
  try {
    return (await commands.call<{ views: OpenedView[] }>("system.workbench/list-views", {})).views;
  } catch (error) {
    console.warn("[files] system.workbench/list-views:", error);
    return [];
  }
}

/** The open views showing a file at or inside `uri` (instances keyed by a file URI). */
async function viewsWithin(uri: string): Promise<OpenedView[]> {
  return (await openedViews()).filter(
    (v) =>
      typeof v.instance === "string" &&
      v.instance.startsWith("file:///") &&
      isWithin(v.instance, uri),
  );
}

/** Re-key the open editors of what moved from `from` to `to`: same tabs, new URIs and titles. */
async function followMove(from: string, to: string): Promise<void> {
  for (const view of await viewsWithin(from)) {
    const instance = rebase(view.instance as string, from, to);
    try {
      await commands.call("system.workbench/update-view", {
        id: view.id,
        instance,
        input: { ...(isObject(view.input) ? view.input : {}), uri: instance },
        title: basenameOf(instance),
      });
    } catch (error) {
      console.warn(`[files] ${view.id} could not follow the move:`, error);
    }
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// --- Targets -----------------------------------------------------------------------------------

/** The URI given, else the explorer's selection; a `FilesError` with neither. */
function target(uri: string | undefined, what = "a file or folder"): string {
  const chosen = uri ?? explorerState().selected;
  if (!chosen) throw new FilesError(`Select ${what} in the Explorer first.`);
  return toUri(chosen);
}

/** The folder new entries go to: the URI given (a file's folder), else the selection's. */
async function folderFor(uri: string | undefined): Promise<string> {
  await startExplorer();
  const chosen = uri ?? explorerState().selected ?? explorerState().roots[0];
  if (!chosen) throw new FilesError("There is no mount to create entries in.");
  const entry = await statOrFail(toUri(chosen));
  return entry.kind === "directory" ? entry.uri : parentOf(entry.uri);
}

/** A folder's name as dialogs show it: the mount's title for a root. */
async function displayName(uri: string): Promise<string> {
  return (await stat(uri))?.name ?? basenameOf(uri);
}

// --- Opening -------------------------------------------------------------------------------------

function choicesFor(entry: EntryInfo): EditorChoice[] {
  return editorsFor(editors(), entry.mimeType ?? mimeTypeOf(entry.name, fileTypes()), entry.name);
}

async function openIn(entry: EntryInfo, editor: EditorChoice): Promise<string> {
  return openView({
    view: editor.view,
    instance: entry.uri,
    input: { uri: entry.uri },
    title: entry.name,
  });
}

/** `open`: a file in its default editor (or the one named), revealed; a folder revealed and expanded. */
export async function openCommand(input: { uri?: string; editor?: string } = {}) {
  try {
    const entry = await statOrFail(target(input.uri, "a file"));
    if (entry.kind === "directory") {
      await reveal(entry.uri);
      await expand(entry.uri);
      return {};
    }
    const choices = choicesFor(entry);
    const editor = input.editor
      ? (choices.find((c) => c.id === input.editor) ??
        (() => {
          throw new FilesError(`The editor "${input.editor}" does not open ${entry.name}.`);
        })())
      : choices[0];
    if (!editor) {
      void notifications
        .show(notification("no-editor"), {
          name: entry.name,
          mimeType: entry.mimeType ?? "these",
        })
        .catch(() => {});
      return {};
    }
    await reveal(entry.uri);
    return { id: await openIn(entry, editor) };
  } catch (error) {
    report("Could not open the file", error);
    throw error;
  }
}

/** `open-with`: pick one of the editors that take the file in a dialog. */
export async function openWithCommand(input: { uri?: string } = {}) {
  const entry = await statOrFail(target(input.uri, "a file"));
  if (entry.kind !== "file") throw new FilesError(`${entry.name} is a folder.`);
  const choices = choicesFor(entry);
  if (choices.length === 0) {
    void notifications
      .show(notification("no-editor"), { name: entry.name, mimeType: entry.mimeType ?? "these" })
      .catch(() => {});
    return {};
  }
  const answer = await dialogs.show(dialog("open-with"), {
    name: entry.name,
    choices: choices.map((c) => ({
      id: c.id,
      label: c.title,
      ...(c.default ? { description: "Default" } : {}),
    })),
  });
  if (answer.action === "cancel" || answer.action === undefined) return {};
  const editor = choices.find((c) => c.id === answer.value) ?? choices[0];
  if (!editor) return {};
  return { id: await openIn(entry, editor) };
}

/** `open-file`: a URI or a path asked in a dialog, then opened. */
export async function openFileCommand(input: { uri?: string } = {}) {
  let uri = input.uri;
  if (!uri) {
    const answer = await dialogs.show(dialog("open-file"), { value: "file:///browser/" });
    if (answer.action !== "open" || !answer.value?.trim()) return {};
    uri = answer.value;
  }
  const result = await openCommand({ uri: toUri(uri) });
  await reveal(toUri(uri)).catch(() => {});
  return result;
}

// --- Reading and writing ---------------------------------------------------------------------

export async function readCommand(input: { uri: string; encoding?: "text" | "base64" }) {
  const { entry, bytes } = await readBytes(toUri(input.uri));
  const mimeType = entry.mimeType ?? "application/octet-stream";
  const encoding = input.encoding ?? "text";
  return {
    uri: entry.uri,
    ...(encoding === "base64"
      ? { base64: toBase64(bytes) }
      : { text: new TextDecoder().decode(bytes) }),
    mimeType,
    size: entry.size,
    mtime: entry.mtime,
  };
}

export async function writeCommand(input: { uri: string; text?: string; base64?: string }) {
  if (input.text !== undefined && input.base64 !== undefined)
    throw new FilesError("Give `text` or `base64`, not both.");
  const bytes =
    input.base64 !== undefined
      ? fromBase64(input.base64)
      : new TextEncoder().encode(input.text ?? "");
  const entry = await writeBytes(toUri(input.uri), bytes);
  return { uri: entry.uri, size: entry.size, mtime: entry.mtime };
}

export async function statCommand(input: { uri: string }) {
  const uri = toUri(input.uri);
  const entry = await stat(uri);
  return entry ? { ...entry, exists: true } : { uri, exists: false };
}

export async function listCommand(input: { uri: string }) {
  return { entries: await list(toUri(input.uri)) };
}

export async function mimeTypeCommand(input: { uri: string }) {
  return { mimeType: mimeTypeOf(basenameOf(toUri(input.uri)), fileTypes()) };
}

export async function editorsForCommand(input: { uri: string }) {
  const name = basenameOf(toUri(input.uri));
  return {
    editors: editorsFor(editors(), mimeTypeOf(name, fileTypes()), name).map((e) => ({
      id: e.id,
      title: e.title,
      view: e.view,
      default: e.default,
    })),
  };
}

// --- Creating ------------------------------------------------------------------------------------

async function askName(
  id: "new-file" | "new-folder" | "rename",
  params: Record<string, unknown>,
  action: string,
): Promise<string | undefined> {
  const answer = await dialogs.show(dialog(id), params);
  if (answer.action !== action || answer.value === undefined) return undefined;
  return answer.value;
}

export async function newFileCommand(input: { uri?: string; name?: string } = {}) {
  const folder = await folderFor(input.uri);
  const name =
    input.name ??
    (await askName("new-file", { folder: await displayName(folder), name: "" }, "create"));
  if (name === undefined) return {};
  const uri = childOf(folder, checkName(name));
  if (await stat(uri)) throw new FilesError(`${checkName(name)} exists already.`);
  await writeBytes(uri, new Uint8Array());
  await expand(folder);
  select(uri);
  if (choicesFor((await stat(uri)) as EntryInfo).length > 0) await openCommand({ uri });
  return { uri };
}

export async function newFolderCommand(input: { uri?: string; name?: string } = {}) {
  const folder = await folderFor(input.uri);
  const name =
    input.name ??
    (await askName("new-folder", { folder: await displayName(folder), name: "" }, "create"));
  if (name === undefined) return {};
  const uri = childOf(folder, checkName(name));
  if (await stat(uri)) throw new FilesError(`${checkName(name)} exists already.`);
  await makeFolder(uri);
  changed(folder);
  await expand(folder);
  select(uri);
  return { uri };
}

// --- Renaming, moving, deleting --------------------------------------------------------------

/** Move an entry to a free URI, the explorer and the open editors following. */
async function moveTo(from: string, to: string): Promise<void> {
  await moveEntry(from, to);
  entryMoved(from, to);
  await followMove(from, to);
}

export async function renameCommand(input: { uri?: string; name?: string } = {}) {
  const uri = target(input.uri);
  if (isMountRoot(uri)) throw new FilesError("A mount cannot be renamed.");
  const entry = await statOrFail(uri);
  const name = input.name ?? (await askName("rename", { name: entry.name }, "rename"));
  if (name === undefined || checkName(name) === entry.name) return {};
  const to = childOf(parentOf(uri), checkName(name));
  await moveTo(uri, to);
  select(to);
  return { uri: to };
}

/** `move`: into a folder (a drop in the explorer), or to a new URI. */
export async function moveCommand(input: { from: string; to: string }) {
  try {
    const from = toUri(input.from);
    const given = toUri(input.to);
    const there = await stat(given);
    const to = there?.kind === "directory" ? childOf(given, basenameOf(from)) : given;
    if (to === from) return { uri: from };
    await moveTo(from, to);
    if (there?.kind === "directory") await expand(given);
    select(to);
    return { uri: to };
  } catch (error) {
    report("Could not move", error);
    throw error;
  }
}

export async function deleteCommand(input: { uri?: string; confirm?: boolean } = {}) {
  const uri = target(input.uri);
  if (isMountRoot(uri)) throw new FilesError("A mount's root cannot be deleted.");
  const entry = await statOrFail(uri);
  if (input.confirm !== false && settingsOf().confirmDelete) {
    const contents = entry.kind === "directory" ? ` and everything in it` : "";
    const answer = await dialogs.show(dialog("delete"), {
      name: entry.name,
      kind: entry.kind === "directory" ? "Folder" : "File",
      contents,
    });
    if (answer.action !== "delete") return { deleted: false };
  }
  for (const view of await viewsWithin(uri)) {
    try {
      await commands.call("system.workbench/close-view", { id: view.id });
    } catch (error) {
      console.warn(`[files] ${view.id} did not close:`, error);
    }
  }
  const deleted = await removeEntry(uri);
  entryMoved(uri);
  return { deleted };
}

// --- The clipboard ---------------------------------------------------------------------------------

export async function copyCommand(input: { uri?: string } = {}) {
  setClipboard({ uri: target(input.uri), mode: "copy" });
  return {};
}

export async function cutCommand(input: { uri?: string } = {}) {
  const uri = target(input.uri);
  if (isMountRoot(uri)) throw new FilesError("A mount cannot be cut.");
  setClipboard({ uri, mode: "cut" });
  return {};
}

export async function pasteCommand(input: { uri?: string } = {}) {
  const clip = explorerState().clipboard;
  if (!clip) throw new FilesError("Nothing to paste: copy or cut a file first.");
  const folder = await folderFor(input.uri);
  const source = await statOrFail(clip.uri);
  if (clip.mode === "cut" && parentOf(clip.uri) === folder) {
    setClipboard(undefined);
    return { uri: clip.uri };
  }
  const name = freeName(source.name, await namesIn(folder), source.kind === "directory");
  const to = childOf(folder, name);
  if (clip.mode === "cut") {
    await moveTo(clip.uri, to);
    setClipboard(undefined);
  } else {
    await copyEntry(clip.uri, to);
    changed(folder);
  }
  await expand(folder);
  select(to);
  return { uri: to };
}

export async function duplicateCommand(input: { uri?: string } = {}) {
  const uri = target(input.uri);
  if (isMountRoot(uri)) throw new FilesError("A mount cannot be duplicated.");
  const entry = await statOrFail(uri);
  const folder = parentOf(uri);
  const to = childOf(
    folder,
    freeName(entry.name, await namesIn(folder), entry.kind === "directory"),
  );
  await copyEntry(uri, to);
  changed(folder);
  select(to);
  return { uri: to };
}

// --- The explorer ------------------------------------------------------------------------------

export async function refreshCommand() {
  await refresh();
  return {};
}

export async function collapseAllCommand() {
  collapseAll();
  return {};
}

export async function revealCommand(input: { uri: string }) {
  await openView({ view: EXPLORER_VIEW });
  await startExplorer();
  await reveal(toUri(input.uri));
  return {};
}

export async function showExplorerCommand() {
  await openView({ view: EXPLORER_VIEW });
  return {};
}

export async function copyPathCommand(input: { uri?: string } = {}) {
  const uri = target(input.uri);
  await host.clipboard.writeText(uri);
  void notifications.show(notification("copied-path"), { uri }).catch(() => {});
  return { uri };
}

export async function propertiesCommand(input: { uri?: string } = {}) {
  const uri = target(input.uri);
  await statOrFail(uri);
  select(uri);
  await openView({ view: PROPERTIES_VIEW });
  return {};
}

// --- First run -------------------------------------------------------------------------------------

let welcomed = false;

/** On a freshly seeded storage, open welcome.md once (as the Theia prototype shows it). */
export async function welcomeOnce(): Promise<void> {
  if (welcomed) return;
  welcomed = true;
  const { seeded } = await storage();
  if (!seeded) return;
  const uri = `${(await roots())[0]}/welcome.md`;
  const entry = await stat(uri);
  if (!entry) return;
  const editor = choicesFor(entry)[0];
  if (!editor) return;
  select(uri);
  await openIn(entry, editor).catch((error: unknown) =>
    console.warn("[files] welcome.md not opened:", error),
  );
}

/** Whether a name is shown as text by default (for the properties view). */
export function isText(entry: EntryInfo): boolean {
  return entry.kind === "file" && isTextType(entry.mimeType ?? "", fileTypes());
}

export { extensionOf };
