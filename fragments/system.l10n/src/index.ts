// PROTOTYPE fragment: l10n. statewalker-platform's system.l10n on this model: the interface
// language and the texts in it (the `L10n` adapter, l10n.ts), the bundles fragments contribute
// (`messages()`), and the setting in Appearance. The way to switch from the menu (View > Display
// Language…) is the workbench's: l10n is the lower layer and imports no other fragment.
// The language is a setting, set in the User scope (the profile), so the user's choice follows
// them to each of their runtimes; the runtime writes menus, views and dialogs in it, and every
// open view reloads when it changes (the runtime's `Settings` reloads them on every set).
// It declares no command and no view: only adapters (`provide`), its setting and its texts.

import { defineFragment, provide, Settings, setting, Texts } from "@statewalker/core.kernel";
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
    // the runtime's texts: what a declaration's `ctx.t` reads (core.kernel, Ctx)
    provide(Texts, { level: "workspace", create: (ws) => new WorkspaceL10n(ws) }),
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
