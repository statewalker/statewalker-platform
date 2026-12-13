// PROTOTYPE fragment: markdown. Views of markdown resources (outline, html, editor) over the files
// fragment's content, the recently opened notes, and its save command.
// Source of the pattern: do-active-runtime's markdown fragment.

import { defineFragment, messages, setting, settingsGroup } from "../../src/model/fragment.ts";
import { FileContent } from "../files/api.ts";
import { L10n } from "../l10n/api.ts";
import { adapters } from "./adapters.ts";
import { MARKDOWN } from "./api.ts";
import { commands } from "./commands.ts";
import { server, settings } from "./server.ts";
import { views } from "./views.ts";

export default defineFragment({
  id: MARKDOWN,
  version: "1.0.0",
  title: "Markdown",
  settings,
  requires: [FileContent, L10n],
  server,
  contributes: (f) => [
    ...adapters(f),
    ...views(f),
    ...commands(),
    settingsGroup({ id: "editor", title: "Editor", order: 20 }),
    settingsGroup({ id: "editor.markdown", title: "Markdown" }),
    setting<typeof settings>({
      key: "theme",
      group: "editor.markdown",
      title: "Preview theme",
      description: "How the HTML view draws a note",
      type: "choice",
      choices: [
        { value: "plain", label: "Plain" },
        { value: "notes-light", label: "Notes (light)" },
      ],
    }),
    messages("de", {
      "settingsGroups.editor.title": "Editor",
      "settingsGroups.editor.markdown.title": "Markdown",
      "settings.theme.title": "Vorschau-Design",
      "settings.theme.description": "Wie die HTML-Ansicht eine Notiz zeichnet",
      "settings.theme.choices.plain": "Schlicht",
      "settings.theme.choices.notes-light": "Notizen (hell)",
      "editor.body": "Markdown",
      "editor.save": "Speichern",
      "editor.outline": "Gliederung",
      "editor.saved": "{uri} gespeichert",
    }),
    messages("fr", {
      "settingsGroups.editor.title": "Éditeur",
      "settingsGroups.editor.markdown.title": "Markdown",
      "settings.theme.title": "Thème de l'aperçu",
      "settings.theme.description": "Comment la vue HTML dessine une note",
      "settings.theme.choices.plain": "Sobre",
      "settings.theme.choices.notes-light": "Notes (clair)",
      "editor.body": "Markdown",
      "editor.save": "Enregistrer",
      "editor.outline": "Plan",
      "editor.saved": "{uri} enregistré",
    }),
    messages("ru", {
      "settingsGroups.editor.title": "Редактор",
      "settingsGroups.editor.markdown.title": "Markdown",
      "settings.theme.title": "Тема предпросмотра",
      "settings.theme.description": "Как HTML-вид рисует заметку",
      "settings.theme.choices.plain": "Простая",
      "settings.theme.choices.notes-light": "Заметки (светлая)",
      "editor.body": "Markdown",
      "editor.save": "Сохранить",
      "editor.outline": "Оглавление",
      "editor.saved": "{uri} сохранён",
    }),
  ],
});
