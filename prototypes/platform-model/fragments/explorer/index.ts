// PROTOTYPE fragment: explorer. apps/files' files fragment on this platform: the files commands
// (commands.ts, the same set as apps/files'), the Explorer, File Properties and file panels as
// view objects shared by every connection (views.ts), menus and keys (menus.ts), its settings
// page, and a client half for what only a page can do, uploads and downloads (client.ts).

import { defineFragment, provide } from "../../src/model/fragment.ts";
import { Settings, Views } from "../../src/model/runtime-api.ts";
import { FileContent, ProjectFiles } from "../files/api.ts";
import { Workbench } from "../workbench/api.ts";
import { EXPLORER, FILE_TRANSFER } from "./api.ts";
import { commands } from "./commands.ts";
import { menus } from "./menus.ts";
import { FilesState, State } from "./state.ts";
import { views } from "./views.ts";

export default defineFragment({
  id: EXPLORER,
  version: "1.0.0",
  title: "Files",
  settings: { showHidden: false, foldersFirst: true, confirmDelete: true, associations: "" },
  settingsSchema: {
    showHidden: {
      title: "Show hidden files",
      description: "Names that start with a dot",
      type: "boolean",
    },
    foldersFirst: { title: "Folders first", type: "boolean" },
    confirmDelete: { title: "Confirm delete", description: "Ask before deleting", type: "boolean" },
    associations: {
      title: "Editor associations",
      description: "Default editors: *.md=files/text-editor, image/*=…",
      type: "string",
    },
  },
  requires: [ProjectFiles, FileContent, Views, Settings, Workbench],
  client: { source: "client.ts", components: [FILE_TRANSFER] },
  contributes: () => [
    provide(State, { level: "workspace", create: (ws) => new FilesState(ws) }),
    ...views(),
    ...commands(),
    ...menus(),
  ],
});
