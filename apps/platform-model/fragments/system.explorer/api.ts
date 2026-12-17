// The explorer fragment's public contract: its view objects' ids and the commands of its layouts
// (explorers, panels, File Properties). The commands on files themselves (open, create, rename,
// move, delete, the clipboard, mounts) are the files fragment's (fragments/system.files/api.ts); the
// explorer provides their selection (`FileSelection`) and puts them in its menus.

import { commandToken } from "@statewalker/core.kernel";
import type { OnClash } from "@statewalker/system.files/api";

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

type Shown = { surfaceId: string };
type At = { uri?: string };
type Transfer = { from: string[]; to: string; onClash?: OnClash };

export const ShowExplorer = commandToken<Record<string, never>, Shown>(`${ID}/show-explorer`);

/** A drop: asks Copy or Move (or takes `op`), then copy-to or move-to. */
export const Drop = commandToken<
  Transfer & { op?: "copy" | "move" },
  { done: string[] } | { cancelled: true }
>(`${ID}/drop`);

export const Refresh = commandToken<Record<string, never>, { ok: true }>(`${ID}/refresh`);
export const CollapseAll = commandToken<Record<string, never>, { ok: true }>(`${ID}/collapse-all`);
/** One more explorer, rooted at the folder `uri` (or the selection's folder): `explorer-<n>`,
 * with its own open folders, selection and scroll window. */
export const NewExplorer = commandToken<At, Shown>(`${ID}/new-explorer`);
/** Selects `uri` in the explorer last used that holds it (else the main one), its folders
 * expanded. */
export const Reveal = commandToken<{ uri: string }, { ok: true }>(`${ID}/reveal`);
export const Properties = commandToken<At, Shown>(`${ID}/properties`);
/** A file panel on the folder `uri` (or the first project's root), beside the others. */
export const NewPanel = commandToken<At, Shown>(`${ID}/new-panel`);
/** A file panel on the selection's folder. */
export const OpenPanel = commandToken<At, Shown>(`${ID}/open-panel`);
