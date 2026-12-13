// The explorer fragment's public contract: apps/files' files commands (for the page, the menus
// and agents), its view objects' ids, and the client component its surface uses. A command with
// no `uri` acts on the selection of the view last used (the explorer, or a file panel). One that
// would ask (a name, a confirmation, a clash) takes the answer as an argument too, so a caller
// with no page never has to answer a dialog.

import { commandToken } from "../../src/model/tokens.ts";

export const EXPLORER = "org.example.explorer";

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

type Shown = { surfaceId: string };
type At = { uri?: string };
/** What to do when the target has an entry of that name: replace it, keep both (a free name),
 * skip it. Asked in a dialog when absent. */
export type OnClash = "replace" | "keep" | "skip";
type Transfer = { from: string[]; to: string; onClash?: OnClash };

// ---- opening --------------------------------------------------------------------------------
export const ShowExplorer = commandToken<Record<string, never>, Shown>("files/show-explorer");
/** A file in its default editor (or `editor`, a provider id), revealed in the explorer; a folder
 * is revealed and expanded. */
export const OpenResource = commandToken<At & { editor?: string; reveal?: boolean }, Shown>(
  "files/open",
);
/** Picks one of the file's editors in a dialog (or `editor`). */
export const OpenWith = commandToken<At & { editor?: string }, Shown | { cancelled: true }>(
  "files/open-with",
);
/** Asks for a URI (or takes `path`) and opens it. */
export const OpenFile = commandToken<{ path?: string }, Shown | { cancelled: true }>(
  "files/open-file",
);
export const EditorsFor = commandToken<
  { uri: string },
  { editors: { id: string; source: string; default: boolean }[] }
>("files/editors-for", { access: "read" });
/** Makes `editor` (asked when absent) the default of the file's extension. */
export const ConfigureDefaultEditor = commandToken<
  At & { editor?: string },
  { pattern: string; editor: string } | { cancelled: true }
>("files/configure-default-editor");

// ---- creating, renaming, deleting -----------------------------------------------------------
/** In the folder `uri` (or the selection's), named `name` (asked when absent); a file opens. */
/** Writes files into the folder at `uri` (a file's: its folder; none: the selection's). The page's
 * Upload item picks them and sends each as base64. */
export const Upload = commandToken<
  At & { files: { name: string; base64: string }[] },
  { uris: string[] }
>("files/upload");
/** A file's name and bytes (base64), which the page's Download item saves. */
export const Download = commandToken<At, { name: string; base64: string }>("files/download", {
  access: "read",
});
export const NewFile = commandToken<At & { name?: string }, { uri: string } | { cancelled: true }>(
  "files/new-file",
  {
    expose: ["agent", "mcp"],
    input: {
      type: "object",
      properties: {
        uri: { type: "string", description: "The folder (resource://<project>/<path>)" },
        name: { type: "string", description: "The file's name; asked in a dialog when absent" },
      },
      additionalProperties: false,
    },
  },
);
export const NewFolder = commandToken<
  At & { name?: string },
  { uri: string } | { cancelled: true }
>("files/new-folder");
export const Rename = commandToken<At & { name?: string }, { uri: string } | { cancelled: true }>(
  "files/rename",
);
/** Moves `from` to `to` (into it when `to` is a folder); open editors follow. */
export const Move = commandToken<{ from: string; to: string }, { uri: string }>("files/move");
/** Deletes `uri` (or `uris`, or the selection) after a dialog, unless `confirm` is false or the
 * setting "Confirm delete" is off; its open editors close. */
export const Delete = commandToken<
  At & { uris?: string[]; confirm?: boolean },
  { deleted: string[] } | { cancelled: true }
>("files/delete", {
  expose: ["agent", "mcp"],
  input: {
    type: "object",
    properties: {
      uri: { type: "string" },
      uris: { type: "array", items: { type: "string" } },
      confirm: { type: "boolean", description: "false: no dialog (an agent with no page)" },
    },
    additionalProperties: false,
  },
});
/** A copy beside it, under a free name ("a copy.md"). */
export const Duplicate = commandToken<At, { uri: string }>("files/duplicate");

// ---- the clipboard, copy-to and move-to -----------------------------------------------------
export const Copy = commandToken<At & { uris?: string[] }, { clipboard: string[] }>("files/copy");
export const Cut = commandToken<At & { uris?: string[] }, { clipboard: string[] }>("files/cut");
/** The clipboard into the folder `uri` (or the selection's); a copy into its own folder takes a
 * free name. */
export const Paste = commandToken<At & { onClash?: OnClash }, { done: string[] }>("files/paste");
/** Entries into the folder `to`, across projects too; a folder never goes inside itself. */
export const CopyTo = commandToken<Transfer, { done: string[] }>("files/copy-to");
export const MoveTo = commandToken<Transfer, { done: string[] }>("files/move-to");
/** A drop: asks Copy or Move (or takes `op`), then copy-to or move-to. */
export const Drop = commandToken<
  Transfer & { op?: "copy" | "move" },
  { done: string[] } | { cancelled: true }
>("files/drop");

// ---- the explorer and the panels ------------------------------------------------------------
export const Refresh = commandToken<Record<string, never>, { ok: true }>("files/refresh");
export const CollapseAll = commandToken<Record<string, never>, { ok: true }>("files/collapse-all");
/** One more explorer, rooted at the folder `uri` (or the selection's folder): `explorer-<n>`,
 * with its own open folders, selection and scroll window. */
export const NewExplorer = commandToken<At, Shown>("files/new-explorer");
/** Selects `uri` in the explorer last used that holds it (else the main one), its folders
 * expanded. */
export const Reveal = commandToken<{ uri: string }, { ok: true }>("files/reveal");
/** The URI, as a notification (the page copies it). */
export const CopyPath = commandToken<At, { uri: string }>("files/copy-path");
export const Properties = commandToken<At, Shown>("files/properties");
/** A file panel on the folder `uri` (or the first project's root), beside the others. */
export const NewPanel = commandToken<At, Shown>("files/new-panel");
/** A file panel on the selection's folder. */
export const OpenPanel = commandToken<At, Shown>("files/open-panel");

// ---- storages -------------------------------------------------------------------------------
/** Mounts a storage as the project `name` (its id), shown as `title`, its files at
 * `resource://<mountPoint>/…` (both `name` when absent). */
export const Mount = commandToken<
  {
    name: string;
    backend: string;
    root?: string;
    handle?: string;
    title?: string;
    mountPoint?: string;
  },
  { projects: string[] }
>("files/mount");
/** Renames a mount for people (`title`), or moves it to another mount point: its open editors
 * close, as for a move. */
export const EditMount = commandToken<
  { name: string; title?: string; mountPoint?: string },
  { name: string; title: string; mountPoint: string }
>("files/edit-mount");
/** Takes a project out of the workspace (its files stay in their storage). */
export const Unmount = commandToken<
  { name?: string; uri?: string; confirm?: boolean },
  { projects: string[] }
>("files/unmount");
