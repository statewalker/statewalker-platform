// The explorer fragment's public contract: its view objects' ids, the commands of its layouts
// (explorers, panels, File Properties) with their title, input, output and errors (Valibot, plain
// JSON Schema at run time; ADR fragment-declaration-api), and the typed changes that reload its
// views. The commands on files themselves (open, create, rename, move, delete, the clipboard,
// mounts) are the files fragment's (fragments/system.files/api.ts); the explorer provides their
// selection (`FileSelection`) and puts them in its menus.

import { changeToken, commandToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "system.explorer";

/** The explorer's menus other fragments add items to: its toolbar and its rows' context menu. */
export const TITLE_MENU = `${ID}/title`;
export const CONTEXT_MENU = `${ID}/context`;

/** The main explorer's view object (every project a root): its id is its surface id. More
 * explorers, each on its own folder, are `explorer-<n>` (`NewExplorer`). */
export const EXPLORER_VIEW = "explorer";
/** An explorer's id: the main one or `explorer-<n>`. */
export const isExplorerId = (id: string) => id === EXPLORER_VIEW || /^explorer-\d+$/.test(id);
/** The mounts (one per workspace): each storage's name and mount point, shown by the settings
 * dialog in its group Files › Mounts. */
export const MOUNTS_VIEW = "mounts";
/** File Properties (one per workspace): follows the selection. */
export const PROPERTIES_VIEW = "properties";

const Shown = v.object({ surfaceId: v.pipe(v.string(), v.description("The view's surface id")) });
const Ok = v.object({ ok: v.literal(true) });
/** A command's optional `uri`: the selection's when absent (a context menu gives its row's). */
const At = (what: string) => v.object({ uri: v.optional(v.pipe(v.string(), v.description(what))) });
/** No arguments of its own (a menu item may pass more). */
const None = v.object({});
const NotFound = json(
  v.pipe(v.object({ uri: v.string() }), v.description('"{uri}" is in no mount of this workspace')),
);
const failure = (entries: v.ObjectEntries, message: string) =>
  json(v.pipe(v.object(entries), v.description(message)));
/** What a drop fails with besides: what copying or moving fails with (system.files' copy-to and
 * move-to, run by it: a nested command's code reaches the caller only if declared here), with
 * system.files' messages, and the dialog with no page to show it. */
const Transferring = {
  "bad-uri": failure({ uri: v.string() }, "Not a resource URI of this workspace: {uri}"),
  "storage-unavailable": failure(
    { storage: v.string() },
    "This storage is kept by a browser ({storage}): open the app there",
  ),
  unavailable: failure({ title: v.string() }, 'unavailable: no page to ask "{title}"'),
  "not-a-folder": failure({ uri: v.string() }, "{uri} is not a folder"),
  "move-root": failure({ uri: v.string() }, "{uri} is a project's root"),
  "into-itself": failure({ name: v.string() }, "Cannot put {name} inside itself"),
  "cannot-move": failure({ from: v.string(), to: v.string() }, "Cannot move {from} to {to}"),
  "cannot-copy": failure({ from: v.string(), to: v.string() }, "Cannot copy {from} to {to}"),
};
const NoMount = json(v.pipe(v.object({}), v.description("Nothing is mounted to show")));

export const ShowExplorer = commandToken(`${ID}/show-explorer`, {
  title: "Explorer",
  input: json(None),
  output: json(Shown),
});

/** A drop: asks Copy or Move (or takes `op`), then copy-to or move-to. */
export const Drop = commandToken(`${ID}/drop`, {
  title: "Drop",
  input: json(
    v.strictObject({
      from: v.pipe(v.array(v.string()), v.description("The dropped entries' URIs")),
      to: v.pipe(
        v.string(),
        v.minLength(1),
        v.description("Where they were dropped: a folder, or a file of the folder"),
      ),
      op: v.optional(
        v.pipe(v.picklist(["copy", "move"]), v.description("Copy or move; asked when absent")),
      ),
      onClash: v.optional(
        v.pipe(
          v.picklist(["replace", "keep", "skip"]),
          v.description("When the target has an entry of that name; asked in a dialog when absent"),
        ),
      ),
    }),
  ),
  output: json(
    v.union([
      v.looseObject({ done: v.array(v.string()) }),
      v.object({ cancelled: v.literal(true) }),
    ]),
  ),
  errors: { "not-found": NotFound, ...Transferring },
});

export const Refresh = commandToken(`${ID}/refresh`, {
  title: "Refresh",
  input: json(None),
  output: json(Ok),
});

export const CollapseAll = commandToken(`${ID}/collapse-all`, {
  title: "Collapse All",
  input: json(None),
  output: json(Ok),
});

/** One more explorer, rooted at the folder `uri` (or the selection's folder): `explorer-<n>`,
 * with its own open folders, selection and scroll window. */
export const NewExplorer = commandToken(`${ID}/new-explorer`, {
  title: "New Explorer",
  input: json(At("The folder it is rooted at (a file's folder); the selection's when absent")),
  output: json(Shown),
  errors: { "not-found": NotFound, "no-mount": NoMount },
});

/** Selects `uri` in the explorer last used that holds it (else the main one), its folders
 * expanded. */
export const Reveal = commandToken(`${ID}/reveal`, {
  title: "Reveal in Explorer",
  input: json(
    v.object({ uri: v.pipe(v.string(), v.minLength(1), v.description("The entry to select")) }),
  ),
  output: json(Ok),
  errors: { "not-found": NotFound },
});

export const Properties = commandToken(`${ID}/properties`, {
  title: "Properties",
  input: json(At("The entry to show; the selection's when absent")),
  output: json(Shown),
  errors: { "not-found": NotFound },
});

/** A file panel on the folder `uri` (or the first project's root), beside the others. */
export const NewPanel = commandToken(`${ID}/new-panel`, {
  title: "New File Panel",
  input: json(At("The folder it shows; the first mount's root when absent")),
  output: json(Shown),
  errors: { "not-found": NotFound, "no-mount": NoMount },
});

/** A file panel on the selection's folder. */
export const OpenPanel = commandToken(`${ID}/open-panel`, {
  title: "Open in File Panel",
  input: json(At("The folder it shows (a file's folder); the selection's when absent")),
  output: json(Shown),
  errors: { "not-found": NotFound, "no-mount": NoMount },
});

/** What File Properties shows changed: the view in front, or the selection of the view last
 * used (`view`). */
export const ShownChanged = changeToken<{ view: string }>(`${ID}/shown-changed`);
/** The explorer's views list their files again (Refresh, a storage added or removed): the
 * explorers, the file panels, File Properties and the mounts reload. */
export const FilesRefreshed = changeToken(`${ID}/files-refreshed`);
