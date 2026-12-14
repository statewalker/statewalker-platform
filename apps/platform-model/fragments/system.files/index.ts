// PROTOTYPE fragment: files. The storage behind resources, and every operation on files. Its
// instance opens the project's FilesApi (the backend the project declares,
// src/storage/files-backends.ts: sqlite, node, opfs, local) and serves it as webrun-files-rpc; its
// adapters give every project that FilesApi and every resource its content, so other fragments
// reach files only through `ProjectFiles` and `FileContent` (api.ts). Its commands open files in
// their editors (editors.ts: each fragment declares its own) and create, rename, move, copy,
// delete, upload, download and mount (operations.ts), on the `FileSelection` when given no URI
// (the explorer provides it). It also contributes the fallback "editor" view (CodeMirror, its
// client half's `CodeEditor`) and its save command.
//
// Replaces (for the prototype): files.core FilesApi + mount table, workspace.core's ContentRead/
// ContentWrite/Text adapters and files:* commands; apps/files fragments/files' storages (NOTES.md §2).

import { defineFragment, messages, setting, settingsGroup } from "../../src/model/fragment.ts";
import { Settings, Views } from "../../src/model/runtime-api.ts";
import { L10n } from "../system.l10n/api.ts";
import { Workbench } from "../system.workbench/api.ts";
import { adapters } from "./adapters.ts";
import { CODE_EDITOR, ID as FILES } from "./api.ts";
import { commands } from "./commands.ts";
import { editorChoices } from "./editors.ts";
import { operations } from "./operations.ts";
import { server } from "./server.ts";
import { views } from "./views.ts";

const defaults = {
  confirmDelete: true,
  associations: "",
  markdownEditor: "org.statewalker.markdown/editor",
};
const own = setting<typeof defaults>;

/** Its settings, in the settings dialog's groups Files and Files › Editors. */
const settings = () => [
  settingsGroup({ id: "files", title: "Files", order: 10 }),
  settingsGroup({
    id: "files.editors",
    title: "Editors",
    description: "Which editor opens a file",
  }),
  own({
    key: "confirmDelete",
    group: "files",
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
      return project ? editorChoices(workspace, project.resource("x.md")) : [];
    },
  }),
  own({
    key: "associations",
    group: "files.editors",
    title: "Editor associations",
    description: "Default editors: *.md=system.files/text-editor, image/*=…",
    type: "string",
  }),
];

export default defineFragment({
  id: FILES,
  version: "1.0.0",
  title: "Files",
  settings: defaults,
  requires: [L10n, Settings, Views, Workbench],
  server,
  client: { source: "client.ts", components: [CODE_EDITOR] },
  contributes: (f) => [
    ...adapters(f),
    ...views(),
    ...commands(),
    ...operations(),
    ...settings(),
    // English plural forms (the inline text is "other"); the other languages are its sidecars
    messages("en", { "items.one": "{count} item" }),
  ],
});
