// PROTOTYPE fragment: explorer. apps/files' files fragment on this platform: the files commands
// (commands.ts, the same set as apps/files'), the Explorer, File Properties and file panels as
// view objects shared by every connection (views.ts), menus and keys (menus.ts), its settings (in
// the settings dialog's groups), and a client half for what only a page can do, uploads and
// downloads (client.ts).

import {
  defineFragment,
  messages,
  provide,
  setting,
  settingsGroup,
} from "../../src/model/fragment.ts";
import { Settings, Views } from "../../src/model/runtime-api.ts";
import { FileContent, ProjectFiles } from "../files/api.ts";
import { L10n } from "../l10n/api.ts";
import { Workbench } from "../workbench/api.ts";
import { EXPLORER, FILE_TRANSFER, MOUNTS_VIEW } from "./api.ts";
import { commands, editorChoices } from "./commands.ts";
import { menus } from "./menus.ts";
import { FilesState, MOUNTS_TYPE, State } from "./state.ts";
import { views } from "./views.ts";

const defaults = {
  showHidden: false,
  foldersFirst: true,
  confirmDelete: true,
  associations: "",
  markdownEditor: "markdown/editor",
};
const own = setting<typeof defaults>;

/** Its settings, in the settings dialog's groups Files › Explorer and Files › Editors. */
const settings = () => [
  settingsGroup({ id: "files", title: "Files", order: 10 }),
  settingsGroup({
    id: "files.explorer",
    title: "Explorer",
    description: "The files tree and panels",
  }),
  settingsGroup({
    id: "files.editors",
    title: "Editors",
    description: "Which editor opens a file",
  }),
  settingsGroup({
    id: "files.mounts",
    title: "Mounts",
    description:
      "Each storage's name, and its mount point: the path its files are at (resource://<mount point>/…)",
    order: -1,
    view: { id: MOUNTS_VIEW, type: MOUNTS_TYPE },
  }),
  own({
    key: "showHidden",
    group: "files.explorer",
    title: "Show hidden files",
    description: "Names that start with a dot",
    type: "boolean",
  }),
  own({ key: "foldersFirst", group: "files.explorer", title: "Folders first", type: "boolean" }),
  own({
    key: "confirmDelete",
    group: "files.explorer",
    title: "Confirm delete",
    description: "Ask before deleting",
    type: "boolean",
  }),
  own({
    key: "markdownEditor",
    group: "files.editors",
    title: "Markdown editor",
    description: "What a Markdown file opens in (Open With offers the others)",
    type: "choice",
    // the editors that take a Markdown file here, by the fragments the runtime has
    choices: async (workspace) => {
      const project = workspace.projects()[0];
      return project ? editorChoices(project.resource("x.md")) : [];
    },
  }),
  own({
    key: "associations",
    group: "files.editors",
    title: "Editor associations",
    description: "Default editors: *.md=files/text-editor, image/*=…",
    type: "string",
  }),
];

export default defineFragment({
  id: EXPLORER,
  version: "1.0.0",
  title: "Files",
  settings: defaults,
  // the toolbar's icons (Lucide's), served beside the page; a sidecar may replace any per language
  assets: ["new-file.svg", "new-folder.svg", "refresh.svg", "collapse.svg"],
  requires: [ProjectFiles, FileContent, Views, Settings, Workbench, L10n],
  client: { source: "client.ts", components: [FILE_TRANSFER] },
  contributes: () => [
    provide(State, { level: "workspace", create: (ws) => new FilesState(ws) }),
    ...views(),
    ...commands(),
    ...menus(),
    ...settings(),
    // its own texts: English plural forms (the inline text is "other"); the other languages are
    // its sidecars (fragments/explorer.de, .fr, .ru)
    messages("en", { "items.one": "{count} item" }),
  ],
});
