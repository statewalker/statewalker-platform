// PROTOTYPE fragment: files. The storage behind resources. Its instance opens the project's
// FilesApi (the backend the project declares, src/storage/files-backends.ts: sqlite, node, opfs,
// local) and serves it as webrun-files-rpc; its adapters give every project that FilesApi and
// every resource its content, so other fragments reach files only through `ProjectFiles` and
// `FileContent` (api.ts). It also contributes the fallback "editor" view and its save command.
//
// Replaces (for the prototype): files.core FilesApi + mount table, workspace.core's ContentRead/
// ContentWrite/Text adapters and files:* commands; apps/files fragments/files' storages (NOTES.md §2).

import { defineFragment, messages } from "../../src/model/fragment.ts";
import { L10n } from "../l10n/api.ts";
import { adapters } from "./adapters.ts";
import { FILES } from "./api.ts";
import { commands } from "./commands.ts";
import { server } from "./server.ts";
import { views } from "./views.ts";

export default defineFragment({
  id: FILES,
  version: "1.0.0",
  title: "Files",
  requires: [L10n],
  server,
  contributes: (f) => [
    ...adapters(f),
    ...views(),
    ...commands(),
    messages("de", {
      "editor.body": "Text",
      "editor.save": "Speichern",
      "editor.saved": "{uri} gespeichert",
    }),
    messages("fr", {
      "editor.body": "Texte",
      "editor.save": "Enregistrer",
      "editor.saved": "{uri} enregistré",
    }),
    messages("ru", {
      "editor.body": "Текст",
      "editor.save": "Сохранить",
      "editor.saved": "{uri} сохранён",
    }),
  ],
});
