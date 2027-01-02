// The operations on files: apps/files' files commands, run by the explorer's menus and keys, the
// views' buttons, the JSON API and agents alike. Each works through `ProjectFiles` (ops.ts), asks
// through the workbench's dialogs only when an answer was not given as an argument, and tells the
// workspace what changed, which reloads the views showing it. A command with no `uri` takes the
// `FileSelection` (the explorer provides it); a new or renamed entry is revealed there. A failure
// the caller can act on is one of the token's declared errors (api.ts).

import {
  Access,
  AgentGate,
  byAgent,
  type Ctx,
  command,
  fail,
  mountPointOf,
  parseUri,
  Settings,
  shownPath,
  toBase64,
  Vault,
  Views,
  type Workspace,
  within,
} from "@statewalker/core.sdk";
import { Editor } from "@statewalker/core.sdk/a2ui";
import type { ViewRef } from "@statewalker/core.sdk/views";
import { Workbench } from "@statewalker/system.workbench/api";
import { offerUndo } from "@statewalker/system.workbench/undo";
import {
  ConfigureDefaultEditor,
  Copy,
  CopyPath,
  CopyTo,
  Cut,
  Delete,
  DeleteForGood,
  Download,
  Duplicate,
  EditMount,
  EditorsFor,
  ID as FILES,
  FileContent,
  FileDeletes,
  type FileDeletesApi,
  FileSelection,
  LARGEST_FILE,
  MarkdownAdapter,
  Mount,
  Move,
  MoveTo,
  NewFile,
  NewFolder,
  NO_VIEWER,
  OpenFile,
  OpenResource,
  OpenWith,
  Paste,
  PlaceFiles,
  Rename,
  RestoreFromTrash,
  type SectionPlace,
  ShowFile,
  Unmount,
  Upload,
  ViewsOf,
} from "./api.js";
import {
  ASSOCIATIONS,
  closeEditors,
  defaultEditor,
  editorChoices,
  editorName,
  editorsOf,
  followEditors,
  inlineRef,
  openEditor,
  openRendition,
  parseAssociations,
} from "./editors.js";
import { Refusal, refusing, resourceAt } from "./failures.js";
import { movesOf } from "./moves.js";
import { ask, childUri, isRoot, kindOf, locate, nameOf, parentUri, transfer } from "./ops.js";
import { changeMount, keepsHistories, secretsOf } from "./storages.js";
import { toTrash } from "./trash.js";
import { fitting, INLINE_BYTES, incomingOf, inMB, place, writeAll } from "./uploads.js";

export const CONFIRM_DELETE = `${FILES}/confirm-delete`;
const cancelled = { cancelled: true as const };

type Clipboard = { uris: string[]; cut: boolean };

/** Copy's and Cut's entries, each member's own, per workspace (in memory: a runtime put to sleep
 * forgets them). */
const clipboards = new WeakMap<Workspace, Map<string, Clipboard>>();

/** The caller's name; none for the runtime itself. */
const userOf = (ctx: Ctx) =>
  ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;

const clipboardOf = (ctx: Ctx) => clipboards.get(ctx.workspace)?.get(userOf(ctx) ?? "");

function keep(ctx: Ctx, clipboard: Clipboard | undefined) {
  const all = clipboards.get(ctx.workspace) ?? new Map<string, Clipboard>();
  clipboards.set(ctx.workspace, all);
  if (clipboard) all.set(userOf(ctx) ?? "", clipboard);
  else all.delete(userOf(ctx) ?? "");
}

/** Tells the caller alone, or everyone for the runtime itself. */
const tell = (ctx: Ctx, message: string, level: "info" | "error" = "info") => {
  const user = userOf(ctx);
  ctx.get(Workbench).notify(level, message, user ? { user } : {});
};

/** Whoever shows files to the caller, if anything does (the explorer). */
const selectionOf = (ctx: Ctx) => ctx.workspace.getFor(FileSelection, ctx.caller);

const noSelection = () => new Refusal("no-selection", {}, "Select a file or folder first");

/** Where the section `key` is in the file; undefined when it has none, or can't be read. */
async function placeOf(
  workspace: Workspace,
  uri: string,
  key: string,
): Promise<SectionPlace | undefined> {
  const document = await resourceAt(workspace, uri)
    .get(MarkdownAdapter)
    ?.document()
    .catch(() => undefined);
  return document?.sections.find((s) => s.key === key)?.place;
}

/** `uri`, else the selection's first entry; refused when there is none. */
async function targetOf(ctx: Ctx, uri: string | undefined): Promise<string> {
  const picked = uri ?? (await selectionOf(ctx)?.selection())?.[0];
  if (!picked) throw noSelection();
  return picked;
}

/** `uris`, else [`uri`], else the selection. */
async function targetsOf(ctx: Ctx, uri?: string, uris?: string[]): Promise<string[]> {
  const picked = uris?.length ? uris : uri ? [uri] : ((await selectionOf(ctx)?.selection()) ?? []);
  if (!picked.length) throw noSelection();
  return picked;
}

/** Where new entries go: the folder `uri` (or its parent when it is a file), else the
 * selection's, else the selection's own folder (a panel's), else the first project's root. */
async function folderOf(ctx: Ctx, uri?: string): Promise<string> {
  const selection = selectionOf(ctx);
  const picked = uri ?? (await selection?.selection())?.[0];
  if (!picked) {
    const folder = await selection?.folder();
    if (folder) return folder;
    const first = ctx.workspace.storages()[0];
    if (!first) throw new Refusal("no-project", {}, "No project to create in");
    return first.root;
  }
  const at = locate(ctx, picked);
  return (await kindOf(at)) === "directory" ? at.uri : parentUri(at.uri);
}

/** Shows `uri` where the person picks files, if anything shows them. */
const reveal = (ctx: Ctx, uri: string) => selectionOf(ctx)?.reveal(uri);

const isName = (name: string) => !!name && !name.includes("/") && name !== "." && name !== "..";

/** A name from the arguments, or asked; undefined when the dialog was cancelled. One that can't be
 * used, or that `taken` finds in use, is asked again, with the reason and what was typed. */
async function nameFor(
  ctx: Ctx,
  /** Where it is made, when the title does not say. */
  folder: string | undefined,
  given: string | undefined,
  title: string,
  /** What the button says it does. */
  button: string,
  value: string,
  taken: (name: string) => Promise<boolean>,
  /** A new file's: the name typed, with the ending it gets when it has none. */
  complete?: (name: string) => string,
  /** What to say, once, about a name that can be meant but seldom is. */
  doubt?: (name: string) => Promise<string | undefined>,
): Promise<string | undefined> {
  if (given !== undefined) {
    const name = given.trim();
    if (!isName(name)) throw new Refusal("not-a-name", { name }, 'Not a name: "{name}"');
    return name;
  }
  const message = folder && (await ctx.t("name.in", "In {folder}", { folder: shownPath(folder) }));
  let typed = value;
  let problem: string | undefined;
  let doubted: string | undefined;
  for (;;) {
    const answer = await ask(ctx, {
      title,
      ...(message ? { message } : {}),
      ...(problem ? { problem } : {}),
      inputs: [
        {
          name: "name",
          label: await ctx.t("dialog.name", "Name"),
          value: typed,
          // typing keeps the extension
          select: "stem",
          ...(complete
            ? {
                help: await ctx.t(
                  "newFile.ending",
                  "Without an ending, it is a page (.md). For another file, type its ending: data.csv.",
                ),
              }
            : {}),
        },
      ],
      choices: [
        { id: "ok", label: button, variant: "primary" },
        { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
      ],
    });
    if (answer.choice !== "ok") return undefined;
    typed = String(answer.values.name ?? "").trim();
    if (complete && isName(typed)) typed = complete(typed);
    if (!isName(typed))
      problem = await ctx.t("name.unusable", 'A name can\'t be empty, "." or "..", or have a "/".');
    else if (await taken(typed))
      problem = await ctx.t("name.taken", '"{name}" exists here already. Choose another name.', {
        name: typed,
      });
    else {
      problem = typed === doubted ? undefined : await doubt?.(typed);
      if (!problem) return typed;
      doubted = typed;
    }
  }
}

/** Files known by a name without an ending. */
const BARE = /^(\.|(makefile|dockerfile|license|caddyfile)$)/i;

/** The name of a new file: a page (.md), unless it has an ending of its own. "St. Moritz" and
 * "Plan 1.2" have none. */
export const newFileName = (name: string) =>
  BARE.test(name) || /\.(?!\d+$)[a-z0-9]+$/i.test(name) ? name : `${name}.md`;

/** Whether `folder` has an entry of that name. */
const takenIn = (ctx: Ctx, folder: string) => async (name: string) => {
  const at = locate(ctx, childUri(folder, name));
  return at.files.exists(at.path);
};

/** The files counted of a folder before it is "more than" that many. */
const MOST_COUNTED = 1000;
/** Entries named in a question. */
const MOST_SHOWN = 10;

/** What a delete takes away, a line each: where it is, and how many files a folder holds. */
async function goesAway(ctx: Ctx, uris: string[]): Promise<string> {
  const lines = await Promise.all(
    uris.slice(0, MOST_SHOWN).map(async (uri) => {
      const at = locate(ctx, uri);
      const shown = shownPath(at.uri);
      if (isRoot(at) || (await kindOf(at)) !== "directory") return shown;
      let count = 0;
      try {
        for await (const e of at.files.list(at.path, { recursive: true })) {
          if (e.kind === "file") count += 1;
          if (count > MOST_COUNTED) break;
        }
      } catch {
        // one that can't be read is not counted
        return shown;
      }
      const files =
        count > MOST_COUNTED
          ? await ctx.t("delete.filesMany", "more than {count} files", { count: MOST_COUNTED })
          : count === 1
            ? await ctx.t("delete.file", "1 file")
            : await ctx.t("delete.files", "{count} files", { count });
      return `${shown} (${files})`;
    }),
  );
  const more = uris.length - lines.length;
  if (more > 0) lines.push(await ctx.t("delete.more", "and {count} more", { count: more }));
  return lines.join("\n");
}

/** Where else the files of `uris` go, as the fragments that know say (`FileDeletes`): a paragraph for
 * the question, none when nowhere. */
async function goesElsewhere(ctx: Ctx, uris: string[]): Promise<string[]> {
  const { workspace, caller } = ctx;
  const told = await Promise.all(
    workspace.registry.match(workspace, FileDeletes.id).map(async (provider) => {
      const api = provider.create(workspace) as FileDeletesApi;
      return api.also(uris, caller ? { caller } : {});
    }),
  );
  const all = [...new Set(told.flat())].filter((uri) => !uris.includes(uri));
  if (!all.length) return [];
  const lines = all.slice(0, MOST_SHOWN).map((uri) => shownPath(uri));
  if (all.length > lines.length)
    lines.push(
      await ctx.t("delete.more", "and {count} more", { count: all.length - lines.length }),
    );
  const title = await ctx.t(
    "delete.also",
    "The folder is synchronized: the copy there is deleted too:",
  );
  return [`${title}\n${lines.join("\n")}`];
}

/** `uris` without those that are inside another one of them. */
const outermost = (uris: string[]) =>
  [...new Set(uris)].filter((uri) => !uris.some((other) => uri !== other && within(uri, other)));

const extOf = (uri: string) => {
  const name = nameOf(uri);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot) : "";
};

const describe = async (ctx: Ctx, uris: string[]) =>
  uris.length === 1
    ? nameOf(uris[0] ?? "")
    : ctx.t("items", "{count} items", { count: uris.length });

/** The mount point `value` as stored; refused when it is not one. */
function mountPoint<K extends typeof Mount | typeof EditMount>(token: K, value: string) {
  try {
    return mountPointOf(value);
  } catch {
    return fail(token as typeof Mount, "not-a-mount-point", { mountPoint: value });
  }
}

/** What deletes entries: for good, or to the trash, where Undo brings them back from. The question
 * before the trash offers "Delete for Good" too: what is in the trash takes up its storage. */
const deletion =
  (forGood: boolean) =>
  async (
    ctx: Ctx,
    {
      uri,
      uris,
      confirm,
      notice = true,
    }: { uri?: string; uris?: string[]; confirm?: boolean; notice?: boolean },
  ) => {
    const { workspace } = ctx;
    const targets = outermost(
      (await targetsOf(ctx, uri, uris)).map((target) => locate(ctx, target).uri),
    );
    // refused before anything is asked, or goes
    const root = targets.find((target) => isRoot(locate(ctx, target)));
    if (root) return fail(Delete, "delete-root", { uri: root });
    // the first target's settings: a project's manifest may turn the confirmation off
    const settings = targets[0]
      ? resourceAt(workspace, targets[0]).require(Settings)
      : ctx.get(Settings);
    // for good, an agent's word that its call was approved is not enough
    const agent = byAgent(ctx);
    let permanent = forGood;
    const asked = permanent
      ? agent || confirm !== false
      : (confirm ??
        // the setting spares the person their own questions, not those about an agent that no policy
        // asks about
        ((agent && !workspace.registry.has(AgentGate.id)) ||
          (await settings.get(CONFIRM_DELETE)) !== false));
    const elsewhere = await goesElsewhere(ctx, targets);
    if (asked) {
      // a question answered in band is a yes or a no
      const either = !permanent && !ctx.ask;
      const answer = await ask(ctx, {
        title:
          targets.length === 1
            ? await ctx.t("delete.title", "Delete {name}?", { name: nameOf(targets[0] ?? "") })
            : await ctx.t("delete.titleMany", "Delete {count} items?", {
                count: targets.length,
              }),
        message: [
          await goesAway(ctx, targets),
          ...elsewhere,
          permanent
            ? await ctx.t("delete.message", "This cannot be undone.")
            : either
              ? await ctx.t(
                  "delete.either",
                  "Delete moves to the trash: for 30 days it can come back, and still takes up space in its storage. Delete for Good frees the space now, and cannot be undone.",
                )
              : await ctx.t(
                  "delete.trash",
                  "It stays in the trash for 30 days, and can come back from there.",
                ),
        ].join("\n\n"),
        choices: [
          {
            id: "delete",
            label: await ctx.t("delete.ok", "Delete"),
            variant: either ? "primary" : "destructive",
          },
          ...(either
            ? [
                {
                  id: "for-good",
                  label: await ctx.t("trash.erase.ok", "Delete for Good"),
                  variant: "destructive" as const,
                },
              ]
            : []),
          { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
        ],
      });
      if (answer.choice === "for-good") permanent = true;
      else if (answer.choice !== "delete") return cancelled;
    }
    const deleted: string[] = [];
    const trashed: string[] = [];
    const failed: { uri: string; error?: unknown }[] = [];
    // one that can't go keeps none of the others
    for (const target of targets) {
      const at = locate(ctx, target);
      try {
        const gone = permanent ? await at.files.remove(at.path) : await toTrash(ctx, at);
        if (gone === undefined || gone === false) {
          failed.push({ uri: at.uri });
          continue;
        }
        if (gone && gone !== true) trashed.push(gone);
      } catch (error) {
        failed.push({ uri: at.uri, error });
        continue;
      }
      await closeEditors(workspace, at.uri);
      at.resource.changed();
      deleted.push(at.uri);
    }
    await selectionOf(ctx)?.removed(deleted);
    if (trashed.length && notice)
      await offerUndo(
        ctx,
        [
          deleted.length === 1
            ? await ctx.t("delete.done", "Moved to the trash: {name}", {
                name: nameOf(deleted[0] ?? ""),
              })
            : await ctx.t("delete.doneMany", "{count} items moved to the trash", {
                count: deleted.length,
              }),
          ...(elsewhere.length
            ? [await ctx.t("delete.synchronized", "Their synchronized copies go too.")]
            : []),
        ].join("\n"),
        RestoreFromTrash,
        { refs: trashed },
      );
    const done = { deleted, ...(trashed.length && { trashed }) };
    const [first] = failed;
    if (!first) return done;
    if (!deleted.length) {
      if (first.error) throw first.error;
      return fail(Delete, "not-deleted", { uri: first.uri });
    }
    ctx.get(Workbench).notify(
      "warning",
      await ctx.t("delete.left", "Deleted: {count}. Could not be deleted: {left}", {
        count: deleted.length,
        left: failed.map((f) => shownPath(f.uri)).join(", "),
      }),
    );
    return { ...done, failed: failed.map((f) => f.uri) };
  };

/** The largest file read while its editor is chosen, in bytes. */
const READ_AHEAD = 256 * 1024;

export const operations = () => [
  command(
    OpenResource,
    refusing(OpenResource, async (ctx, { uri, editor, reveal: show = true, focus, section }) => {
      if (uri && parseUri(uri).kind === "view")
        return { surfaceId: await openRendition(ctx, uri, focus) };
      const target = await targetOf(ctx, uri);
      const at = locate(ctx, target);
      const stats = isRoot(at) ? undefined : await at.files.stats(at.path);
      const kind = isRoot(at) ? "directory" : stats?.kind;
      const size = stats?.kind === "file" ? stats.size : 0;
      if (!kind) return fail(OpenResource, "not-found", { uri: at.uri });
      if (kind === "directory") return { surfaceId: (await reveal(ctx, at.uri)) ?? "" };
      // its editor asks for the text right after: it is on its way while the editor is chosen
      if (size <= READ_AHEAD)
        void resourceAt(ctx.workspace, at.uri)
          .require(FileContent)
          .bytes()
          .catch(() => {});
      const surfaceId = await openEditor(ctx, at.uri, editor, focus);
      if (show) await reveal(ctx, at.uri);
      const place = section && (await placeOf(ctx.workspace, at.uri, section));
      return { surfaceId, ...(place ? { place } : {}) };
    }),
  ),

  command(
    ShowFile,
    refusing(ShowFile, async (ctx, { uri, section }) => {
      const at = locate(ctx, uri);
      ctx.get(Access).assert(at.uri, "read", ctx);
      const kind = await kindOf(at);
      if (!kind) return fail(ShowFile, "not-found", { uri: at.uri });
      if (kind === "directory") return fail(ShowFile, "not-a-file", { uri: at.uri });
      const ref = await inlineRef(ctx.workspace, at.uri);
      const part = section
        ? { id: `${ref.id}#${section}`, params: { ...ref.params, section } }
        : {};
      return { surfaceId: await ctx.get(Views).open({ ...ref, ...part }) };
    }),
  ),

  command(
    OpenWith,
    refusing(OpenWith, async (ctx, { uri, editor }) => {
      const { workspace, runtime } = ctx;
      const target = await targetOf(ctx, uri);
      const resource = resourceAt(workspace, target);
      let chosen = editor;
      if (!chosen) {
        const def = await defaultEditor(workspace, resource);
        const answer = await ask(ctx, {
          title: await ctx.t("openWith.title", "Open {name} with…", { name: nameOf(target) }),
          choices: [
            ...(await Promise.all(
              editorsOf(resource).map(async (e) => {
                const name = await editorName(workspace, e);
                return {
                  id: e.id,
                  label:
                    e.id === def
                      ? await ctx.t("openWith.default", "{editor} (default)", { editor: name })
                      : name,
                  variant: e.id === def ? ("primary" as const) : ("default" as const),
                };
              }),
            )),
            {
              id: "configure",
              label: await ctx.t(
                "openWith.configure",
                "Configure Default Editor for '{pattern}'…",
                { pattern: `*${extOf(target)}` },
              ),
            },
            { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice === "cancel") return cancelled;
        if (answer.choice === "configure") {
          await runtime.run(ConfigureDefaultEditor, { uri: target });
          return cancelled;
        }
        chosen = answer.choice;
      }
      return { surfaceId: await openEditor(ctx, target, chosen) };
    }),
  ),

  command(
    OpenFile,
    refusing(OpenFile, async (ctx, { path }) => {
      const { workspace, runtime } = ctx;
      let uri = path;
      if (uri === undefined) {
        const answer = await ask(ctx, {
          title: await ctx.t("openFile.title", "Open File"),
          message: await ctx.t("openFile.message", "A resource URI: resource://<project>/<path>"),
          inputs: [
            {
              name: "uri",
              label: await ctx.t("openFile.uri", "URI"),
              value: `${workspace.storages()[0]?.root ?? "resource://"}/`,
            },
          ],
          choices: [
            { id: "ok", label: await ctx.t("openFile.open", "Open"), variant: "primary" },
            { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "ok") return cancelled;
        uri = String(answer.values.uri ?? "");
      }
      return runtime.run(OpenResource, { uri });
    }),
  ),

  command(
    ViewsOf,
    refusing(ViewsOf, async ({ workspace }, { uri }) => ({
      views: resourceAt(workspace, uri).views(),
    })),
  ),

  command(
    EditorsFor,
    refusing(EditorsFor, async ({ workspace }, { uri }) => {
      const resource = resourceAt(workspace, uri);
      const def = await defaultEditor(workspace, resource);
      // one that would only say that it can't show the file (a .zip in the text editor) is none
      const shows = await Promise.all(
        editorsOf(resource).map(async (e) => {
          // (why an editor can't open the file is told when it is asked to)
          const ref = await resource
            .view<ViewRef>(Editor)
            .openWith(e.id)
            .catch(() => undefined);
          return ref?.type === NO_VIEWER ? [] : [e];
        }),
      );
      return {
        editors: await Promise.all(
          shows.flat().map(async (e) => ({
            id: e.id,
            name: await editorName(workspace, e),
            source: e.source,
            default: e.id === def,
          })),
        ),
      };
    }),
  ),

  command(
    ConfigureDefaultEditor,
    refusing(ConfigureDefaultEditor, async (ctx, { uri, editor }) => {
      const { workspace } = ctx;
      const target = await targetOf(ctx, uri);
      const resource = resourceAt(workspace, target);
      const pattern = extOf(target) ? `*${extOf(target)}` : resource.mime;
      let chosen = editor;
      if (!chosen) {
        const answer = await ask(ctx, {
          title: await ctx.t("defaultEditor.title", "Default editor for '{pattern}'", {
            pattern,
          }),
          choices: [
            ...(await editorChoices(workspace, resource)).map((e) => ({
              id: e.value,
              label: e.label,
            })),
            { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice === "cancel") return cancelled;
        chosen = answer.choice;
      }
      if (!editorsOf(resource).some((e) => e.id === chosen))
        return fail(ConfigureDefaultEditor, "not-its-editor", { uri: target, editor: chosen });
      const settings = ctx.get(Settings);
      const rest = parseAssociations(await settings.get(ASSOCIATIONS)).filter(
        ([p]) => p !== pattern,
      );
      settings.set(ASSOCIATIONS, [...rest, [pattern, chosen]].map((a) => a.join("=")).join(", "));
      return { pattern, editor: chosen };
    }),
  ),

  command(
    NewFile,
    refusing(NewFile, async (ctx, { uri, name }) => {
      const folder = await folderOf(ctx, uri);
      const title = await ctx.t("newFile.title", "New File");
      const picked = await nameFor(
        ctx,
        folder,
        name,
        title,
        await ctx.t("dialog.create", "Create"),
        await ctx.t("newFile.untitled", "Untitled"),
        takenIn(ctx, folder),
        newFileName,
      );
      if (!picked) return cancelled;
      const at = locate(ctx, childUri(folder, picked));
      if (await at.files.exists(at.path)) return fail(NewFile, "exists", { uri: at.uri });
      await at.files.write(at.path, []);
      at.resource.changed();
      await reveal(ctx, at.uri);
      await openEditor(ctx, at.uri);
      return { uri: at.uri };
    }),
  ),

  command(
    NewFolder,
    refusing(NewFolder, async (ctx, { uri, name }) => {
      const folder = await folderOf(ctx, uri);
      const title = await ctx.t("newFolder.title", "New Folder");
      const picked = await nameFor(
        ctx,
        folder,
        name,
        title,
        await ctx.t("dialog.create", "Create"),
        "folder",
        takenIn(ctx, folder),
      );
      if (!picked) return cancelled;
      const at = locate(ctx, childUri(folder, picked));
      if (await at.files.exists(at.path)) return fail(NewFolder, "exists", { uri: at.uri });
      await at.files.mkdir(at.path);
      at.resource.changed();
      await reveal(ctx, at.uri);
      return { uri: at.uri };
    }),
  ),

  command(
    Rename,
    refusing(Rename, async (ctx, { uri, name }) => {
      const { workspace } = ctx;
      const from = locate(ctx, await targetOf(ctx, uri));
      if (isRoot(from)) return fail(Rename, "rename-root", { uri: from.uri });
      const title = await ctx.t("rename.title", "Rename {name}", { name: from.name });
      const picked = await nameFor(
        ctx,
        undefined,
        name,
        title,
        await ctx.t("dialog.rename", "Rename"),
        from.name,
        async (other) => other !== from.name && (await takenIn(ctx, parentUri(from.uri))(other)),
        undefined,
        async (other) => {
          const ending = extOf(from.uri);
          if (!ending || extOf(childUri("resource://a", other)) || (await kindOf(from)) !== "file")
            return undefined;
          return ctx.t(
            "rename.ending",
            'Without its ending "{ending}", this file opens as plain text. Choose Rename again to rename it so.',
            { ending },
          );
        },
      );
      if (!picked) return cancelled;
      if (picked === from.name) return { uri: from.uri };
      const to = locate(ctx, childUri(parentUri(from.uri), picked));
      if (await to.files.exists(to.path)) return fail(Rename, "exists", { uri: to.uri });
      if (!(await from.files.move(from.path, to.path)))
        return fail(Rename, "cannot-move", { from: from.uri, to: to.uri });
      const moves = movesOf(ctx);
      moves.moved({ from: from.uri, to: to.uri });
      await followEditors(workspace, from.uri, to.uri);
      from.resource.changed();
      to.resource.changed();
      await selectionOf(ctx)?.moved(from.uri, to.uri);
      await reveal(ctx, to.uri);
      await moves.settled();
      return { uri: to.uri };
    }),
  ),

  command(
    Move,
    refusing(Move, async (ctx, { from, to }) => {
      const target = locate(ctx, to);
      if ((await kindOf(target)) === "directory") {
        const [moved] = (await transfer(ctx, [from], target.uri, true, "skip")).done;
        return moved ? { uri: moved } : fail(Move, "not-moved", { uri: from });
      }
      const source = locate(ctx, from);
      if (source.resource.mount !== target.resource.mount) {
        const [moved] = (await transfer(ctx, [from], parentUri(target.uri), true, "skip")).done;
        return moved ? { uri: moved } : fail(Move, "not-moved", { uri: from });
      }
      if (await target.files.exists(target.path)) return fail(Move, "exists", { uri: target.uri });
      if (!(await source.files.move(source.path, target.path)))
        return fail(Move, "cannot-move", { from: source.uri, to: target.uri });
      const moves = movesOf(ctx);
      moves.moved({ from: source.uri, to: target.uri });
      await followEditors(ctx.workspace, source.uri, target.uri);
      source.resource.changed();
      target.resource.changed();
      await moves.settled();
      return { uri: target.uri };
    }),
  ),

  command(Delete, refusing(Delete, deletion(false))),
  command(DeleteForGood, refusing(DeleteForGood, deletion(true))),

  command(
    Duplicate,
    refusing(Duplicate, async (ctx, { uri }) => {
      const target = await targetOf(ctx, uri);
      const [copy] = (await transfer(ctx, [target], parentUri(target), false)).done;
      if (!copy) return fail(Duplicate, "not-duplicated", { uri: target });
      await reveal(ctx, copy);
      return { uri: copy };
    }),
  ),

  command(
    Copy,
    refusing(Copy, async (ctx, { uri, uris }) => {
      const picked = await targetsOf(ctx, uri, uris);
      keep(ctx, { uris: picked, cut: false });
      const what = await describe(ctx, picked);
      tell(ctx, await ctx.t("copied", "Copied {what}", { what }));
      return { clipboard: picked };
    }),
  ),

  command(
    Cut,
    refusing(Cut, async (ctx, { uri, uris }) => {
      const picked = await targetsOf(ctx, uri, uris);
      keep(ctx, { uris: picked, cut: true });
      const what = await describe(ctx, picked);
      tell(ctx, await ctx.t("cut", "Cut {what}", { what }));
      return { clipboard: picked };
    }),
  ),

  command(
    Paste,
    refusing(Paste, async (ctx, { uri, onClash }) => {
      const clipboard = clipboardOf(ctx);
      if (!clipboard) return fail(Paste, "nothing-to-paste", {});
      const folder = await folderOf(ctx, uri);
      const pasted = await transfer(ctx, clipboard.uris, folder, clipboard.cut, onClash);
      if (clipboard.cut) {
        // those that did not move can be pasted again
        const left = pasted.failed?.map((f) => f.uri) ?? [];
        keep(ctx, left.length ? { uris: left, cut: true } : undefined);
      }
      return pasted;
    }),
  ),

  command(
    CopyTo,
    refusing(CopyTo, (ctx, { from, to, onClash }) => transfer(ctx, from, to, false, onClash)),
  ),

  command(
    MoveTo,
    refusing(MoveTo, (ctx, { from, to, onClash }) => transfer(ctx, from, to, true, onClash)),
  ),

  command(
    Upload,
    refusing(Upload, async (ctx, { uri, files, folders = [], onClash }) => {
      const folder = await folderOf(ctx, uri);
      const taken = await fitting(ctx, files, (message) => tell(ctx, message, "error"));
      const incoming = incomingOf(
        taken.map((f) => f.name),
        folders,
      );
      const names = await place(ctx, folder, incoming, onClash);
      const { uris, waiting } = await writeAll(ctx, folder, taken, folders, names);
      // the first of them in the folder: a file, or the folder it came in
      const first = Object.values(names)[0];
      if (first) await reveal(ctx, locate(ctx, childUri(folder, first)).uri);
      return { uris, ...(waiting.length ? { waiting } : {}) };
    }),
  ),

  command(
    PlaceFiles,
    refusing(PlaceFiles, async (ctx, { uri, files, folders, onClash }) => {
      const folder = await folderOf(ctx, uri);
      return { folder, names: await place(ctx, folder, incomingOf(files, folders), onClash) };
    }),
  ),

  command(
    Download,
    refusing(Download, async (ctx, { uri }) => {
      const target = await targetOf(ctx, uri);
      const at = locate(ctx, target);
      if ((await kindOf(at)) !== "file") return fail(Download, "not-a-file", { uri: target });
      const stats = await at.files.stats(at.path);
      const size = stats?.kind === "file" ? stats.size : 0;
      if (size > LARGEST_FILE)
        return fail(Download, "too-large", {
          name: nameOf(target),
          size: inMB(size),
          max: inMB(LARGEST_FILE),
        });
      if (size > INLINE_BYTES) return { name: nameOf(target), uri: target };
      const bytes = await at.resource.require(FileContent).bytes();
      return { name: nameOf(target), base64: toBase64(bytes ?? new Uint8Array()) };
    }),
  ),

  command(
    CopyPath,
    refusing(CopyPath, async (ctx, { uri }) => {
      const target = await targetOf(ctx, uri);
      tell(ctx, await ctx.t("path", "Path: {uri}", { uri: target }));
      return { uri: target };
    }),
  ),

  command(Mount, async (ctx, { name, backend, root, handle, title, mountPoint: point }) => {
    const { workspace, runtime } = ctx;
    if ((await runtime.mountNames()).includes(name)) return fail(Mount, "mounted", { name });
    const at = mountPoint(Mount, point ?? name);
    const taken = workspace.mounts().find((p) => p.mountPoint === at);
    if (taken) return fail(Mount, "mount-point-taken", { mountPoint: at, title: taken.title });
    await runtime.addMount({
      name,
      ...(title ? { title } : {}),
      ...(point ? { mountPoint: at } : {}),
      // a database's tables are the mount's own, as a declared project's are (its id)
      files: {
        backend,
        ...(root || backend === "sqlite" ? { root: root || name } : {}),
        ...(handle ? { handle } : {}),
      },
    });
    await selectionOf(ctx)?.refresh();
    return { projects: workspace.mounts().map((p) => p.name) };
  }),

  command(EditMount, async (ctx, { name, title, mountPoint: point }) => {
    const { workspace } = ctx;
    const before = workspace.mounts().find((p) => p.name === name);
    if (!before) return fail(EditMount, "no-mount", { name });
    const at = point === undefined ? before.mountPoint : mountPoint(EditMount, point);
    const taken = workspace.mounts().find((p) => p.name !== name && p.mountPoint === at);
    if (taken) return fail(EditMount, "mount-point-taken", { mountPoint: at, title: taken.title });
    const after = await changeMount(ctx, name, {
      ...(title === undefined ? {} : { title: title.trim() || name }),
      ...(point === undefined ? {} : { mountPoint: at }),
    });
    return { name, title: after.title, mountPoint: after.mountPoint };
  }),

  command(
    Unmount,
    refusing(Unmount, async (ctx, { name: given, uri, confirm = true }) => {
      const { workspace, runtime } = ctx;
      const name = given ?? (uri ? resourceAt(workspace, uri).mount.name : "");
      if (!workspace.mounts().some((p) => p.name === name))
        return fail(Unmount, "no-mount", { name });
      if (confirm) {
        const stays = await ctx.t(
          "unmount.message",
          "Its files stay in their storage; it leaves this workspace.",
        );
        const history =
          (await keepsHistories(workspace.mount(name)).catch(() => false)) &&
          (await ctx.t(
            "unmount.history",
            "Its git history stays in this workspace, and is there again when this folder is mounted again.",
          ));
        const answer = await ask(ctx, {
          title: await ctx.t("unmount.title", "Unmount {name}?", { name }),
          message: history ? `${stays}\n\n${history}` : stays,
          choices: [
            { id: "unmount", label: await ctx.t("unmount.ok", "Unmount"), variant: "destructive" },
            { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "unmount") return { projects: workspace.mounts().map((p) => p.name) };
      }
      const mount = workspace.mount(name);
      const mounted = mount.root;
      const secrets = secretsOf(mount);
      await closeEditors(workspace, mounted);
      await runtime.removeMount(name);
      // its secrets in the vault served it alone
      for (const key of secrets) await ctx.get(Vault).remove(key, { caller: ctx.caller });
      await selectionOf(ctx)?.removed([mounted]);
      await selectionOf(ctx)?.refresh();
      return { projects: workspace.mounts().map((p) => p.name) };
    }),
  ),
];
