// The explorer fragment's public contract: its commands (the page runs `ShowExplorer`).

import type { A2uiMessage } from "../../src/a2ui/messages.ts";
import { commandToken } from "../../src/model/tokens.ts";

export const EXPLORER = "org.example.explorer";

type Ui = A2uiMessage[];

export const ShowExplorer = commandToken<Record<string, never>, Ui>("explorer/show");
export const OpenResource = commandToken<{ uri: string }, Ui>("explorer/open");
export const NewNote = commandToken<{ uri: string }, Ui>("explorer/new-note");
export const Mount = commandToken<
  { name: string; backend: string; root?: string; handle?: string },
  Ui
>("explorer/mount");
