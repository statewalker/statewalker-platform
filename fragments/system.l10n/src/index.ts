// The translation sidecar of system: its  texts,
// one <locale>.json each.

import { defineFragment, provide, Settings, setting } from "@statewalker/core.kernel";
import { DEFAULT_LOCALE, ID as L10N, L10n } from "./api.js";
import { languageName } from "./format.js";
import { WorkspaceL10n } from "./l10n.js";

const defaults = { locale: DEFAULT_LOCALE };

export default defineFragment({
  id: L10N,
  version: "1.0.0",
  title: "Language",
  settings: defaults,
  requires: [Settings],
  contributes: () => [
    provide(L10n, { level: "workspace", create: (ws) => new WorkspaceL10n(ws) }),
    setting<typeof defaults>({
      key: "locale",
      group: "appearance",
      order: -1,
      title: "Display language",
      description: "The language of menus, views and dialogs",
      type: "choice",
      // each language named in itself, the way a person who reads only it finds it
      choices: async (workspace) =>
        workspace
          .require(L10n)
          .locales()
          .map((tag) => ({ value: tag, label: languageName(tag) })),
    }),
  ],
});
