// The l10n fragment's texts in German, French and Russian.

import { messages } from "../../src/model/fragment.ts";

const TEXTS: Record<string, Record<string, string>> = {
  de: {
    "menus.view.l10n/set-language": "Anzeigesprache…",
    "settings.locale.title": "Anzeigesprache",
    "settings.locale.description": "Die Sprache von Menüs, Ansichten und Dialogen",
    "dialog.title": "Anzeigesprache",
    "dialog.message": "Menüs, Ansichten und Dialoge folgen sofort. Jetzt: {current}.",
    "dialog.cancel": "Abbrechen",
  },
  fr: {
    "menus.view.l10n/set-language": "Langue d'affichage…",
    "settings.locale.title": "Langue d'affichage",
    "settings.locale.description": "La langue des menus, des vues et des dialogues",
    "dialog.title": "Langue d'affichage",
    "dialog.message": "Menus, vues et dialogues suivent aussitôt. Actuellement : {current}.",
    "dialog.cancel": "Annuler",
  },
  ru: {
    "menus.view.l10n/set-language": "Язык интерфейса…",
    "settings.locale.title": "Язык интерфейса",
    "settings.locale.description": "Язык меню, видов и диалогов",
    "dialog.title": "Язык интерфейса",
    "dialog.message": "Меню, виды и диалоги переключатся сразу. Сейчас: {current}.",
    "dialog.cancel": "Отмена",
  },
};

export const bundles = () =>
  Object.entries(TEXTS).map(([locale, texts]) => messages(locale, texts));
