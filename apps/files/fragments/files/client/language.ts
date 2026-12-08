// The interface language, switched from the chrome: the `choose-language` command (the View menu,
// the palette, the status bar's language item) lists every locale the fragments' bundles cover,
// each named in its own language, in a dialog; the one picked becomes system.l10n's language, and
// the menus, views, dialogs and status bar follow at once (no reload).
import { dialogs, l10n } from "@statewalker/client.core";
import { dialog } from "./commands.js";
import { t } from "./i18n.js";

/** A locale's name in `inLocale` (`fr` in `fr`: "Français"), capitalised; the tag when unknown. */
export function languageName(tag: string, inLocale: string = tag): string {
  try {
    const name = new Intl.DisplayNames([inLocale], { type: "language" }).of(tag) ?? tag;
    return name.charAt(0).toLocaleUpperCase(inLocale) + name.slice(1);
  } catch {
    return tag;
  }
}

/** `choose-language { locale? }`: switch to `locale`, or to the one picked in a dialog. */
export async function chooseLanguageCommand(input: { locale?: string } = {}) {
  let chosen = input.locale;
  if (chosen === undefined) {
    const current = l10n.locale();
    const answer = await dialogs.show(dialog("language"), {
      current: languageName(current),
      choices: l10n.locales().map((tag) => ({
        id: tag,
        label: languageName(tag),
        description:
          tag.toLowerCase() === current.toLowerCase()
            ? t("language.current", {}, "Current")
            : languageName(tag, current),
      })),
    });
    if (answer.action !== "ok" || !answer.value) return { locale: current };
    chosen = answer.value;
  }
  l10n.setLocale(chosen);
  return { locale: l10n.locale() };
}
