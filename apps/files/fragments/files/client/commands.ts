// The handlers of the files fragment's commands (fragment.client.jsonc's `commands`): JSON in,
// JSON out, on system.commands' bus. Those that act on "the selection" take the explorer's when no
// URI is given, so the menus, keybindings and the palette run them with no input. Editors are
// workbench view instances (system.workbench's open-view, keyed by the file's URI), re-keyed on a
// rename (update-view) and closed on a delete (close-view).
import { commands, dialogs, host, notifications } from "@statewalker/client.core";
import {
  basenameOf,
  checkName,
  childOf,
  type EditorChoice,
  type EntryInfo,
  extensionOf,
  filesError,
  freeName,
  fromBase64,
  isByteStream,
  isMountRoot,
  isTextType,
  isWithin,
  mimeTypeOf,
  parentOf,
  rebase,
  resolveEditors,
  setAssociation,
  toBase64,
  toUri,
} from "@statewalker/files.core";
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
  own,
  readBytes,
  readStream,
  removeEntry,
  roots,
  settingsOf,
  stat,
  statOrFail,
  storage,
  writeBytes,
  writeStream,
} from "./files.js";
import { t, tp } from "./i18n.js";
import { currentSelection, requestSelect } from "./selection.js";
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
export const PANEL_VIEW = `${FILES}/panel`;
export const dialog = (id: string) => `${FILES}/${id}`;
export const notification = (id: string) => `${FILES}/${id}`;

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

export interface OpenedView {
  readonly id: string;
  readonly view: string;
  readonly instance?: string;
  readonly input?: unknown;
  readonly title?: string;
}

export async function openView(input: {
  view: string;
  instance?: string;
  input?: unknown;
  title?: string;
  side?: boolean;
}): Promise<string> {
  const { id } = await commands.call<{ id: string }>("system.workbench/open-view", input);
  return id;
}

export async function openedViews(): Promise<readonly OpenedView[]> {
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

/**
 * Re-key the open editors of what moved from `from` to `to`: same tabs, new URIs and titles; the
 * file panels showing a folder inside it follow it too.
 */
export async function followMove(from: string, to: string): Promise<void> {
  for (const view of await openedViews()) {
    const folder = view.view === PANEL_VIEW && isObject(view.input) ? view.input.uri : undefined;
    if (typeof folder !== "string" || !folder.startsWith("file:///") || !isWithin(folder, from))
      continue;
    const uri = rebase(folder, from, to);
    await commands
      .call("system.workbench/update-view", {
        id: view.id,
        input: { ...(view.input as object), uri },
        title: basenameOf(uri) || uri,
      })
      .catch((error: unknown) => console.warn(`[files] ${view.id} could not follow:`, error));
  }
  for (const view of await viewsWithin(from)) {
    const instance = rebase(view.instance as string, from, to);
    try {
      // A tab still open on the new name (its file gone meanwhile) makes way first: the workbench
      // re-keys no tab onto an identity another holds.
      const target = `${view.view}#${encodeURIComponent(instance)}`;
      if ((await openedViews()).some((v) => v.id === target)) {
        const { closed } = await commands.call<{ closed: boolean }>("system.workbench/close-view", {
          id: target,
        });
        if (!closed)
          throw filesError(
            "unsaved-stays",
            { name: basenameOf(instance), old: basenameOf(view.instance as string) },
            "“{name}” is open with unsaved changes; “{old}” stays open under its old name.",
          );
      }
      await commands.call("system.workbench/update-view", {
        id: view.id,
        instance,
        input: { ...(isObject(view.input) ? view.input : {}), uri: instance },
        title: basenameOf(instance),
      });
    } catch (error) {
      report(t("failed.follow-move", {}, "The editor could not follow the move"), error);
    }
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// --- Targets -----------------------------------------------------------------------------------

/** The URI given, else the selection's first entry; a `FilesError` with neither. */
function target(uri: string | undefined, what: "file" | "entry" = "entry"): string {
  const chosen = uri ?? currentSelection().uris[0];
  if (!chosen)
    throw what === "file"
      ? filesError("select-file", {}, "Select a file in the Explorer first.")
      : filesError("select-entry", {}, "Select a file or folder in the Explorer first.");
  return toUri(chosen);
}

/** The URI given, else every selected entry; a `FilesError` with neither. */
function targets(uri: string | undefined): string[] {
  const chosen = uri !== undefined ? [uri] : [...currentSelection().uris];
  if (chosen.length === 0)
    throw filesError("select-entry", {}, "Select a file or folder in the Explorer first.");
  return chosen.map(toUri);
}

/** The folder new entries go to: the URI given (a file's folder), else the selection's. */
export async function folderFor(uri: string | undefined): Promise<string> {
  await startExplorer();
  const selection = currentSelection();
  const chosen = uri ?? selection.folder ?? selection.uris[0] ?? explorerState().roots[0];
  if (!chosen) throw filesError("no-mounts", {}, "There is no mount to create entries in.");
  const entry = await statOrFail(toUri(chosen));
  return entry.kind === "directory" ? entry.uri : parentOf(entry.uri);
}

/** A folder's name as dialogs show it: the mount's title for a root. */
async function displayName(uri: string): Promise<string> {
  return (await stat(uri))?.name ?? basenameOf(uri);
}

// --- Opening -------------------------------------------------------------------------------------

/** The editors that take a file, the user's default first (settings, then priorities). */
export function choicesFor(entry: Pick<EntryInfo, "name" | "mimeType">): EditorChoice[] {
  const settings = settingsOf();
  return resolveEditors(
    editors(),
    entry.mimeType ?? mimeTypeOf(entry.name, fileTypes()),
    entry.name,
    { markdown: settings.editorMarkdown, associations: settings.editorAssociations },
  );
}

export async function openIn(entry: EntryInfo, editor: EditorChoice): Promise<string> {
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
    const entry = await statOrFail(target(input.uri, "file"));
    if (entry.kind === "directory") {
      await reveal(entry.uri);
      await expand(entry.uri);
      return {};
    }
    const choices = choicesFor(entry);
    const editor = input.editor
      ? (choices.find((c) => c.id === input.editor) ??
        (() => {
          throw filesError(
            "editor-refuses",
            { editor: input.editor, name: entry.name },
            'The editor "{editor}" does not open {name}.',
          );
        })())
      : choices[0];
    if (!editor) {
      void notifications
        .show(notification("no-editor"), {
          name: entry.name,
          mimeType: entry.mimeType ?? t("these", {}, "these"),
        })
        .catch(() => {});
      return {};
    }
    await reveal(entry.uri);
    return { id: await openIn(entry, editor) };
  } catch (error) {
    report(t("failed.open", {}, "Could not open the file"), error);
    throw error;
  }
}

/** `open-with`: pick one of the editors that take the file in a dialog. */
export async function openWithCommand(input: { uri?: string } = {}) {
  const entry = await statOrFail(target(input.uri, "file"));
  if (entry.kind !== "file")
    throw filesError("is-folder", { name: entry.name }, "{name} is a folder.");
  const choices = choicesFor(entry);
  if (choices.length === 0) {
    void notifications
      .show(notification("no-editor"), {
        name: entry.name,
        mimeType: entry.mimeType ?? t("these", {}, "these"),
      })
      .catch(() => {});
    return {};
  }
  const pattern = associationPattern(entry);
  const answer = await dialogs.show(dialog("open-with"), {
    name: entry.name,
    choices: [
      ...choices.map((c) => ({
        id: c.id,
        label: c.title,
        ...(c.default ? { description: t("open-with.default", {}, "Default") } : {}),
      })),
      {
        id: CONFIGURE,
        label: t("open-with.configure", { pattern }, "Configure Default Editor for '{pattern}'…"),
      },
    ],
  });
  if (answer.action === "cancel" || answer.action === undefined) return {};
  if (answer.value === CONFIGURE) {
    await configureDefaultEditorCommand({ uri: entry.uri });
    return {};
  }
  const editor = choices.find((c) => c.id === answer.value) ?? choices[0];
  if (!editor) return {};
  return { id: await openIn(entry, editor) };
}

const CONFIGURE = "configure-default-editor";

/** What a default editor is set for: `*.<ext>`, else the exact file name. */
function associationPattern(entry: Pick<EntryInfo, "name">): string {
  const ext = extensionOf(entry.name);
  return ext ? `*${ext}` : entry.name;
}

/** The `editor.markdown` setting's values (its enum). */
const MARKDOWN_EDITORS = ["markdown", "portable-text", "text", "markdown-preview"];

/**
 * `configure-default-editor`: which editor opens files like this one (`*.<ext>`) from now on.
 * Markdown goes to the `editor.markdown` setting (an association for the same pattern is
 * dropped), anything else to `editor.associations`.
 */
export async function configureDefaultEditorCommand(input: { uri?: string; editor?: string } = {}) {
  const entry = await statOrFail(target(input.uri, "file"));
  if (entry.kind !== "file")
    throw filesError("is-folder", { name: entry.name }, "{name} is a folder.");
  const choices = choicesFor(entry);
  if (choices.length === 0)
    throw filesError("no-editor", { name: entry.name }, "Nothing opens {name}.");
  const pattern = associationPattern(entry);
  let id = input.editor;
  if (id === undefined) {
    const answer = await dialogs.show(dialog("default-editor"), {
      pattern,
      choices: choices.map((c) => ({
        id: c.id,
        label: c.title,
        ...(c.default ? { description: t("default-editor.current", {}, "Current default") } : {}),
      })),
    });
    if (answer.action !== "set" || answer.value === undefined) return {};
    id = answer.value;
  }
  if (!choices.some((c) => c.id === id))
    throw filesError(
      "editor-refuses",
      { editor: id, name: entry.name },
      'The editor "{editor}" does not open {name}.',
    );
  const settings = settingsOf();
  const markdown = entry.mimeType === "text/markdown" && MARKDOWN_EDITORS.includes(id);
  if (markdown) {
    own.set("editor.markdown", id);
    const rest = setAssociation(settings.editorAssociations, pattern, undefined);
    if (rest !== settings.editorAssociations) own.set("editor.associations", rest);
  } else own.set("editor.associations", setAssociation(settings.editorAssociations, pattern, id));
  return { pattern, editor: id };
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

/**
 * `stream` (a `ReadableStream`) passes only on the bus itself: for the user and system code, not
 * for a gated caller (an agent, MCP, HTTP), whose input and output are JSON.
 */
function streamsAllowed(context: CommandContext | undefined): void {
  const caller = context?.caller;
  if (caller && !("kind" in caller && caller.kind === "user"))
    throw filesError(
      "stream-user-only",
      {},
      "A `stream` passes only on the command bus; use `text` or `base64`.",
    );
}

/**
 * A caller other than the user (an agent) names what it acts on: the selection it cannot see is
 * never its default, so the approval the user gives shows the target (statewalker-root#630).
 */
function uriOfCaller(
  uri: string | undefined,
  context: CommandContext | undefined,
): string | undefined {
  const caller = context?.caller;
  if (uri === undefined && caller && !("kind" in caller && caller.kind === "user"))
    throw filesError("uri-required", {}, "Name the `uri`: an agent never acts on the selection.");
  return uri;
}

/** What a handler gets beside its input (system.commands' `CommandContext`), as far as used. */
interface CommandContext {
  readonly caller?: { readonly kind: "user" } | { readonly capability: string };
}

export async function readCommand(
  input: { uri: string; encoding?: "text" | "base64" | "stream" },
  context?: CommandContext,
) {
  const encoding = input.encoding ?? "text";
  if (encoding === "stream") {
    streamsAllowed(context);
    const { entry, stream } = await readStream(toUri(input.uri));
    return {
      uri: entry.uri,
      stream,
      mimeType: entry.mimeType ?? "application/octet-stream",
      size: entry.size,
      mtime: entry.mtime,
    };
  }
  const { entry, bytes } = await readBytes(toUri(input.uri));
  const mimeType = entry.mimeType ?? "application/octet-stream";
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

export async function writeCommand(
  input: { uri: string; text?: string; base64?: string; stream?: unknown },
  context?: CommandContext,
) {
  const given = [input.text, input.base64, input.stream].filter((v) => v !== undefined).length;
  if (given > 1) throw filesError("one-content", {}, "Give one of `text`, `base64` or `stream`.");
  if (input.stream !== undefined) {
    streamsAllowed(context);
    if (!isByteStream(input.stream))
      throw filesError("not-a-stream", {}, "`stream` must be a ReadableStream of bytes.");
    const entry = await writeStream(toUri(input.uri), input.stream);
    return { uri: entry.uri, size: entry.size, mtime: entry.mtime };
  }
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
    editors: choicesFor({ name, mimeType: mimeTypeOf(name, fileTypes()) }).map((e) => ({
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

export async function newFileCommand(
  input: { uri?: string; name?: string } = {},
  context?: CommandContext,
) {
  const folder = await folderFor(uriOfCaller(input.uri, context));
  const name =
    input.name ??
    (await askName("new-file", { folder: await displayName(folder), name: "" }, "create"));
  if (name === undefined) return {};
  const uri = childOf(folder, checkName(name));
  if (await stat(uri))
    throw filesError("name-taken", { name: checkName(name) }, "{name} exists already.");
  await writeBytes(uri, new Uint8Array());
  await expand(folder);
  select(uri);
  requestSelect(uri);
  if (choicesFor((await stat(uri)) as EntryInfo).length > 0) await openCommand({ uri });
  return { uri };
}

export async function newFolderCommand(
  input: { uri?: string; name?: string } = {},
  context?: CommandContext,
) {
  const folder = await folderFor(uriOfCaller(input.uri, context));
  const name =
    input.name ??
    (await askName("new-folder", { folder: await displayName(folder), name: "" }, "create"));
  if (name === undefined) return {};
  const uri = childOf(folder, checkName(name));
  if (await stat(uri))
    throw filesError("name-taken", { name: checkName(name) }, "{name} exists already.");
  await makeFolder(uri);
  changed(folder);
  await expand(folder);
  select(uri);
  requestSelect(uri);
  return { uri };
}

// --- Renaming, moving, deleting --------------------------------------------------------------

/** Move an entry to a free URI, the explorer and the open editors following. */
export async function moveTo(from: string, to: string): Promise<void> {
  await moveEntry(from, to);
  entryMoved(from, to);
  await followMove(from, to);
}

export async function renameCommand(
  input: { uri?: string; name?: string } = {},
  context?: CommandContext,
) {
  const uri = target(uriOfCaller(input.uri, context));
  if (isMountRoot(uri)) throw filesError("mount-rename", {}, "A mount cannot be renamed.");
  const entry = await statOrFail(uri);
  const name = input.name ?? (await askName("rename", { name: entry.name }, "rename"));
  if (name === undefined || checkName(name) === entry.name) return {};
  const to = childOf(parentOf(uri), checkName(name));
  await moveTo(uri, to);
  select(to);
  requestSelect(to);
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
    report(t("failed.move", {}, "Could not move"), error);
    throw error;
  }
}

export async function deleteCommand(
  input: { uri?: string; confirm?: boolean } = {},
  context?: CommandContext,
) {
  const uris = targets(uriOfCaller(input.uri, context));
  if (uris.some(isMountRoot))
    throw filesError("mount-delete", {}, "A mount's root cannot be deleted.");
  const entries = await Promise.all(uris.map(statOrFail));
  if (input.confirm !== false && settingsOf().confirmDelete) {
    const [only] = entries;
    const params =
      entries.length === 1 && only
        ? {
            name: only.name,
            kind:
              only.kind === "directory"
                ? t("delete.kind.folder", {}, "Folder")
                : t("delete.kind.file", {}, "File"),
            contents:
              only.kind === "directory"
                ? t("delete.contents-one", {}, " and everything in it")
                : "",
          }
        : {
            name: tp("items", entries.length, { one: "{count} item", other: "{count} items" }),
            kind: t("delete.kind.items", {}, "Items"),
            contents: entries.some((e) => e.kind === "directory")
              ? t("delete.contents-many", {}, " and everything in them")
              : "",
          };
    const answer = await dialogs.show(dialog("delete"), params);
    if (answer.action !== "delete") return { deleted: false };
  }
  let deleted = false;
  for (const uri of uris) {
    // An editor kept open ("Save changes?" cancelled) keeps its file.
    if (!(await closeViewsWithin(uri))) continue;
    deleted = (await removeEntry(uri)) || deleted;
    entryMoved(uri);
  }
  return { deleted };
}

/**
 * Close the open editors of `uri` and what is inside it. Answers whether all closed: false when
 * one stayed (its "Save changes?" cancelled), and the caller then leaves the entry alone.
 */
export async function closeViewsWithin(uri: string): Promise<boolean> {
  let all = true;
  for (const view of await viewsWithin(uri)) {
    try {
      const { closed } = await commands.call<{ closed: boolean }>("system.workbench/close-view", {
        id: view.id,
      });
      if (!closed) all = false;
    } catch (error) {
      console.warn(`[files] ${view.id} did not close:`, error);
      all = false;
    }
  }
  return all;
}

// --- The clipboard ---------------------------------------------------------------------------------

export async function copyCommand(input: { uri?: string } = {}) {
  setClipboard({ uris: targets(input.uri), mode: "copy" });
  return {};
}

export async function cutCommand(input: { uri?: string } = {}) {
  const uris = targets(input.uri);
  if (uris.some(isMountRoot)) throw filesError("mount-cut", {}, "A mount cannot be cut.");
  setClipboard({ uris, mode: "cut" });
  return {};
}

export async function pasteCommand(input: { uri?: string } = {}) {
  const clip = explorerState().clipboard;
  if (!clip)
    throw filesError("nothing-to-paste", {}, "Nothing to paste: copy or cut a file first.");
  const folder = await folderFor(input.uri);
  const pasted: string[] = [];
  for (const uri of clip.uris) {
    const source = await statOrFail(uri);
    if (clip.mode === "cut" && parentOf(uri) === folder) {
      pasted.push(uri);
      continue;
    }
    const name = freeName(source.name, await namesIn(folder), source.kind === "directory");
    const to = childOf(folder, name);
    if (clip.mode === "cut") await moveTo(uri, to);
    else {
      await copyEntry(uri, to);
      changed(folder);
    }
    pasted.push(to);
  }
  if (clip.mode === "cut") setClipboard(undefined);
  await expand(folder);
  const [first] = pasted;
  if (first) select(first);
  requestSelect(...pasted);
  return { uri: first };
}

export async function duplicateCommand(input: { uri?: string } = {}, context?: CommandContext) {
  const uri = target(uriOfCaller(input.uri, context));
  if (isMountRoot(uri)) throw filesError("mount-duplicate", {}, "A mount cannot be duplicated.");
  const entry = await statOrFail(uri);
  const folder = parentOf(uri);
  const to = childOf(
    folder,
    freeName(entry.name, await namesIn(folder), entry.kind === "directory"),
  );
  await copyEntry(uri, to);
  changed(folder);
  select(to);
  requestSelect(to);
  return { uri: to };
}

// --- The explorer ------------------------------------------------------------------------------

export async function refreshCommand() {
  await refresh();
  // The file panels list their folders again too.
  const folders = (await openedViews()).flatMap((v) =>
    v.view === PANEL_VIEW && isObject(v.input) && typeof v.input.uri === "string"
      ? [v.input.uri]
      : [],
  );
  if (folders.length > 0) changed(...folders);
  return {};
}

export async function collapseAllCommand() {
  collapseAll();
  return {};
}

export async function revealCommand(input: { uri?: string } = {}) {
  const uri = target(input.uri);
  await openView({ view: EXPLORER_VIEW });
  await startExplorer();
  await reveal(uri);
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
