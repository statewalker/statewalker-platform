// PROTOTYPE fragment: l10n. statewalker-platform's system.l10n on this model: the interface
// language and the texts in it (the `L10n` adapter, l10n.ts), the bundles fragments contribute
// (`messages()`), and a way to switch: View > Display Language…, or the setting in Appearance.
// The language is a setting, set in the User scope (the profile), so the user's choice follows
// them to each of their runtimes; the runtime writes menus, views and dialogs in it, and every
// view reloads when it changes (`system.workbench/set-setting`).

import { command, defineFragment, menu, provide, setting } from "../../src/model/fragment.ts";
import { Settings } from "../../src/model/runtime-api.ts";
import { SetSetting, Workbench } from "../system.workbench/api.ts";
import { DEFAULT_LOCALE, ID as L10N, L10n, LOCALE_SETTING, SetLanguage } from "./api.ts";
import { canonicalLocale, languageName } from "./format.ts";
import { WorkspaceL10n } from "./l10n.ts";

const defaults = { locale: DEFAULT_LOCALE };

export default defineFragment({
  id: L10N,
  version: "1.0.0",
  title: "Language",
  settings: defaults,
  // its badge on View > Display Language… ("EN"); each sidecar gives its own ("FR", "DE", "RU")
  assets: ["language.svg"],
  requires: [Settings, Workbench],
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
    command(
      SetLanguage,
      async ({ workspace, runtime }, { locale, scope = "user" }) => {
        const l10n = workspace.require(L10n);
        let chosen = locale;
        if (chosen === undefined) {
          const current = await l10n.locale();
          const t = await l10n.translator(L10N);
          const { choice } = await workspace.require(Workbench).ask({
            title: t("dialog.title", "Display Language"),
            message: t(
              "dialog.message",
              "Menus, views and dialogs follow at once. Now: {current}.",
              {
                current: languageName(current),
              },
            ),
            choices: [
              ...l10n.locales().map((tag) => ({
                id: tag,
                label: languageName(tag),
                variant: tag === current ? ("primary" as const) : undefined,
              })),
              { id: "cancel", label: t("dialog.cancel", "Cancel") },
            ],
          });
          if (choice === "cancel") return { locale: current };
          chosen = choice;
        }
        const tag = canonicalLocale(chosen);
        if (!tag) throw new Error(`Not a language tag: ${chosen}`);
        await runtime.run(SetSetting, { key: LOCALE_SETTING, value: tag, scope });
        return { locale: tag };
      },
      "Set the display language",
    ),
    menu(SetLanguage, {
      menu: "view",
      title: "Display Language…",
      group: "9",
      icon: "asset:language.svg",
    }),
  ],
});
