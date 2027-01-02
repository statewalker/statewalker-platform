// The explorer fragment's public contract: its view objects' ids, the commands of its layouts
// (explorers, panels, File Properties) with their title, input, output and errors (core.sdk's
// schema builders, plain JSON Schema; ADR fragment-declaration-api), and the typed changes that reload its
// views. The commands on files themselves (open, create, rename, move, delete, the clipboard,
// mounts) are the files fragment's (fragments/system.files/api.ts); the explorer provides their
// selection (`FileSelection`) and puts them in its menus.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "system.explorer";
const { command, change, key } = declare(ID);

/** The explorer's menus other fragments add items to: its toolbar (an item with an icon and no
 * group is a button, any other is in the toolbar's "…" menu) and its rows' context menu. */
export const TITLE_MENU = key("title");
export const CONTEXT_MENU = key("context");

/** The main explorer's view object (every project a root): its id is its surface id. Each member has
 * their own, with their selection and open folders: the owner's is `explorer`, another member's
 * `explorer:<name>`. More explorers, each on its own folder, are `explorer-<n>` (`NewExplorer`). */
export const EXPLORER_VIEW = "explorer";
/** The explorers' view type: what an application's layout puts beside them names it. */
export const EXPLORER_TYPE = key("explorer");
/** A member's own view beside the owner's (`explorer`, `properties`). */
export const ownView = (base: string, user: string) => `${base}:${encodeURIComponent(user)}`;
const isViewOf = (base: string) => (id: string) => id === base || id.startsWith(`${base}:`);
/** Somebody's main explorer. */
export const isMainExplorer = isViewOf(EXPLORER_VIEW);
/** An explorer's id: a main one or `explorer-<n>`. */
export const isExplorerId = (id: string) => isMainExplorer(id) || /^explorer-\d+$/.test(id);
/** The mounts (one per workspace): each storage's name and mount point, shown by the settings
 * dialog in its group Files › Mounts. */
export const MOUNTS_VIEW = "mounts";
/** File Properties (one per member, as the main explorer): follows their selection. */
export const PROPERTIES_VIEW = "properties";
export const isProperties = isViewOf(PROPERTIES_VIEW);

/** The two file panes: each id and the one opposite. A page keeps its own folders in them. */
export const PANES = ["pane-1", "pane-2"] as const;
export const oppositePane = (id: string) => (id === PANES[0] ? PANES[1] : PANES[0]);

const Shown = s.object({ surfaceId: s.string({ description: "The view's surface id" }) });
const Ok = s.object({ ok: s.literal(true) });
/** A command's optional `uri`: the selection's when absent (a context menu gives its row's). */
const At = (what: string) => s.object({ uri: s.optional(s.string({ description: what })) });
/** No arguments of its own (a menu item may pass more). */
const None = s.object({});
const NotFound = s.object(
  { uri: s.string() },
  { description: '"{uri}" is in no mount of this workspace' },
);
const failure = (properties: Record<string, ReturnType<typeof s.string>>, message: string) =>
  s.object(properties, { description: message });
/** What a drop fails with besides: what copying or moving fails with (system.files' copy-to and
 * move-to, run by it: a nested command's code reaches the caller only if declared here), with
 * system.files' messages, and the dialog with no page to show it. */
const Transferring = {
  "bad-uri": failure({ uri: s.string() }, "Not a resource URI of this workspace: {uri}"),
  "storage-unavailable": failure(
    { storage: s.string() },
    "This storage is kept by a browser ({storage}): open the app there",
  ),
  unavailable: failure({ title: s.string() }, 'unavailable: no page to ask "{title}"'),
  "not-a-folder": failure({ uri: s.string() }, "{uri} is not a folder"),
  "move-root": failure({ uri: s.string() }, "{uri} is a project's root"),
  "into-itself": failure({ name: s.string() }, "Cannot put {name} inside itself"),
  "cannot-move": failure({ from: s.string(), to: s.string() }, "Cannot move {from} to {to}"),
  "cannot-copy": failure({ from: s.string(), to: s.string() }, "Cannot copy {from} to {to}"),
};
const NoMount = s.object({}, { description: "Nothing is mounted to show" });

export const ShowExplorer = command("show-explorer", {
  title: "Explorer",
  categories: ["Files"],
  tags: ["files"],
  access: "read",
  input: None,
  output: Shown,
});

/** A drop: asks Copy or Move (or takes `op`), then copy-to or move-to. */
export const Drop = command("drop", {
  title: "Drop",
  categories: ["Files"],
  tags: ["files.write.organize"],
  input: {
    from: s.array(s.string(), { description: "The dropped entries' URIs" }),
    to: s.string({
      minLength: 1,
      description: "Where they were dropped: a folder, or a file of the folder",
    }),
    op: s.optional(s.enum(["copy", "move"], { description: "Copy or move; asked when absent" })),
    onClash: s.optional(
      s.enum(["replace", "keep", "skip"], {
        description: "When the target has an entry of that name; asked in a dialog when absent",
      }),
    ),
  },
  output: s.union([
    s.object({ done: s.array(s.string()) }),
    s.object({ cancelled: s.literal(true) }),
  ]),
  errors: { "not-found": NotFound, ...Transferring },
});

export const Refresh = command("refresh", {
  title: "Refresh",
  categories: ["Files"],
  tags: ["files"],
  access: "read",
  input: None,
  output: Ok,
});

export const CollapseAll = command("collapse-all", {
  title: "Collapse All",
  categories: ["Files"],
  tags: ["files"],
  access: "read",
  input: None,
  output: Ok,
});

/** One more explorer, rooted at the folder `uri` (or the selection's folder): `explorer-<n>`,
 * with its own open folders, selection and scroll window. */
export const NewExplorer = command("new-explorer", {
  title: "New Explorer",
  categories: ["Files"],
  tags: ["files"],
  access: "read",
  input: At("The folder it is rooted at (a file's folder); the selection's when absent"),
  output: Shown,
  errors: { "not-found": NotFound, "no-mount": NoMount },
});

/** Selects `uri` in the explorer last used that holds it (else the main one), its folders
 * expanded. */
export const Reveal = command("reveal", {
  title: "Reveal in Explorer",
  categories: ["Files"],
  tags: ["files"],
  access: "read",
  input: s.object({ uri: s.string({ minLength: 1, description: "The entry to select" }) }),
  output: Ok,
  errors: { "not-found": NotFound },
});

export const Properties = command("properties", {
  title: "File Properties",
  categories: ["Files"],
  tags: ["about", "files"],
  access: "read",
  input: At("The entry to show; the selection's when absent"),
  output: Shown,
  errors: { "not-found": NotFound },
});

/** What a file or a folder is: the page shows it in a panel over the files (File Properties, in
 * their context menu), with what other fragments know of it (system.files' `FilesInfo`). */
export const FileInfo = command("file-info", {
  title: "File Properties",
  categories: ["Files"],
  tags: ["files"],
  access: "read",
  input: s.object({ uri: s.string({ minLength: 1, description: "The entry to tell about" }) }),
  output: s.object({
    uri: s.string(),
    name: s.string(),
    icon: s.string(),
    /** Whether a command can open it (a file). */
    file: s.boolean(),
    lines: s.array(s.object({ title: s.string(), value: s.string() })),
    /** The panel's buttons. */
    labels: s.object({ open: s.string(), copyPath: s.string() }),
  }),
  errors: { "not-found": NotFound },
});

/** A file panel on the folder `uri` (or the first project's root), beside the others. */
export const NewPanel = command("new-panel", {
  title: "New File Panel",
  categories: ["Files"],
  tags: ["files"],
  access: "read",
  input: At("The folder it shows; the first mount's root when absent"),
  output: Shown,
  errors: { "not-found": NotFound, "no-mount": NoMount },
});

/** A file panel on the selection's folder. */
export const OpenPanel = command("open-panel", {
  title: "Open in File Panel",
  categories: ["Files"],
  tags: ["files"],
  access: "read",
  input: At("The folder it shows (a file's folder); the selection's when absent"),
  output: Shown,
  errors: { "not-found": NotFound, "no-mount": NoMount },
});

/** The two file panes side by side in the centre, or the pair already open: a file opened from one
 * shows in the other. `start` and `end` are the folders a page starts from; one that had the pair
 * before keeps its own. */
export const ShowPanes = command("show-panes", {
  title: "Two File Panes",
  categories: ["Files"],
  tags: ["files"],
  input: {
    start: s.optional(s.string({ description: "The folder of the first pane, at the start" })),
    end: s.optional(s.string({ description: "The folder of the second pane, at the end" })),
  },
  output: Shown,
  errors: { "not-found": NotFound, "no-mount": NoMount },
});

/** What File Properties shows changed: the view in front, or the selection of the view last
 * used (`view`). */
export const ShownChanged = change<{ view: string }>("shown-changed");
/** The explorer's views list their files again (Refresh, a storage added or removed): the
 * explorers, the file panels, File Properties and the mounts reload. */
export const FilesRefreshed = change("files-refreshed");
