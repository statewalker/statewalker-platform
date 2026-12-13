// The explorer fragment's public contract: its commands (for the page and agents), its view
// object's id, and the client component its surface uses.

import { commandToken } from "../../src/model/tokens.ts";

export const EXPLORER = "org.example.explorer";

/** The explorer's view object (one per workspace): its id is its surface id. */
export const EXPLORER_VIEW = "explorer";

/** The page component for uploads and downloads (client.ts). */
export const FILE_TRANSFER = "FileTransfer";

export interface FileTransferProps {
  /** Where uploads go: a folder's resource URI ("resource://notes/docs"). */
  folder: string;
  /** What Download saves: the selected file's resource URI, or "". */
  selected: string;
}

type Shown = { surfaceId: string };

/** Publishes the explorer (or finds it open). */
export const ShowExplorer = commandToken<Record<string, never>, Shown>("explorer/show");
/** Publishes the resource's editor, the best its MIME type has. */
export const OpenResource = commandToken<{ uri: string }, Shown>("explorer/open");
/** Creates the note if missing, then opens it. */
export const NewNote = commandToken<{ uri: string }, Shown>("explorer/new-note");
export const Mount = commandToken<
  { name: string; backend: string; root?: string; handle?: string },
  { projects: string[] }
>("explorer/mount");
