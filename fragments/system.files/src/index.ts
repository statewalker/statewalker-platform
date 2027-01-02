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
// ContentWrite/Text adapters and files:* commands; apps/files fragments/files' storages (docs/platform-notes.md §2).

import {
  defineFragment,
  messages,
  Settings,
  setting,
  settingsGroup,
  Views,
} from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { adapters } from "./adapters.js";
import { CODE_EDITOR, DOWNLOAD_BUTTON, ID as FILES, TRASH } from "./api.js";
import { changes } from "./changes.js";
import { commands } from "./commands.js";
import { documents } from "./documents.js";
import { editorChoices } from "./editors.js";
import { fileInfo } from "./file-info.js";
import { actionsFindable, findable } from "./find.js";
import { natures } from "./natures.js";
import { operations } from "./operations.js";
import { projects } from "./projects.js";
import { storageTypes } from "./storage-types.js";
import { storages } from "./storages.js";
import { answer, start, trash } from "./trash.js";
import { views } from "./views.js";

const defaults = {
  "confirm-delete": true,
  associations: "",
  // the rich text, where the application has it; the best of the others elsewhere
  "markdown-editor": "org.statewalker.portable-text/editor",
  /** How often an open storage is polled for outside changes (ms): scanned where the host has no
   * watcher. */
  "scan-interval": 2000,
  /** How deep below a mount's root projects are looked for (levels of folders). */
  "project-depth": 4,
};
const own = setting<typeof defaults>;

/** Its settings, in the settings dialog's groups Files and Files › Editors. */
const settings = () => [
  settingsGroup({ id: "files", title: "Files", icon: "files", section: "options", order: 10 }),
  settingsGroup({
    id: "files.editors",
    title: "Editors",
    icon: "file-pen",
    section: "options",
    description: "Which editor opens a file",
  }),
  own({
    key: "confirm-delete",
    was: ["confirmDelete"],
    group: "files",
    title: "Confirm delete",
    description: "Ask before a file is deleted, to the trash or for good",
    type: "boolean",
  }),
  own({
    key: "markdown-editor",
    was: ["markdownEditor"],
    group: "files.editors",
    title: "Markdown editor",
    description:
      "What a Markdown file opens in, for everyone in the workspace (Open With offers the others)",
    type: "choice",
    // the editors that take a Markdown file here, by the fragments the runtime has
    choices: async (workspace) => {
      const project = workspace.storages()[0];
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

/** Projects, with the natures their fragments contribute. */
const withNatures = () => {
  const n = natures();
  return [...projects(n.describe, n.suggest), ...n.contributions];
};

export default defineFragment({
  id: FILES,
  title: "Files",
  settings: defaults,
  requires: [L10n, Settings, Views, Workbench],
  // what was deleted is told of by the commands of the trash alone, by the rules of where it was
  rules: [{ path: `resource://**/${TRASH}`, mode: "hidden" }],
  answer,
  start,
  client: { source: "client.ts", components: [CODE_EDITOR, DOWNLOAD_BUTTON] },
  // its contributions as data (an array), read without running anything; its server part is the
  // package's `./server` entry (src/server.ts), paired by the host
  contributes: [
    ...adapters(),
    ...changes(),
    ...withNatures(),
    ...views(),
    ...commands(),
    ...documents(),
    ...operations(),
    ...trash(),
    ...storages(),
    ...storageTypes(),
    ...fileInfo(),
    findable(),
    actionsFindable(),
    ...settings(),
    // English plural forms (the inline text is "other"); the other languages are its sidecars
    messages("en", { "items.one": "{count} item" }),
  ],
});
