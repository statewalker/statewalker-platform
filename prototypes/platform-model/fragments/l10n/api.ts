// The l10n fragment's public contract: the interface language and the texts in it. The language
// is a setting (`org.example.l10n/locale`, set in the User scope: the profile), so it follows the
// user across their runtimes; the runtime writes every view object, menu and dialog in it.
//
// Fragments contribute bundles with `messages(locale, texts)` (src/model/fragment.ts), English
// being the inline text at each use. The chrome derives the keys of what fragments contribute, in
// the contributor's namespace:
//   menus.<menu>.<command>                 a menu item's title
//   menus.<menu>.title                     a menu bar menu's title (the workbench's)
//   settings.<key>.title | .description    a setting (`key` without the fragment id)
//   settings.<key>.choices.<value>         a choice's label
//   settingsGroups.<id>.title | .description
//   page.<…>                               the page's own texts (the workbench's)
// Any other key is the fragment's own, read with `translator(namespace)`.

import { adapterToken, commandToken } from "../../src/model/tokens.ts";

export const L10N = "org.example.l10n";
/** The interface language's setting: a BCP 47 tag ("fr", "pt-BR"). */
export const LOCALE_SETTING = `${L10N}/locale`;
/** The language of the inline texts. */
export const DEFAULT_LOCALE = "en";

export type MessageParams = Readonly<Record<string, unknown>>;

/** A namespace's text of `key` in the interface language, `english` without one; `{name}` filled
 * from `params`, numbers, dates and lists formatted for the language. With a numeric
 * `params.count`, `key.<plural form>` (one, few, many, other: Intl.PluralRules) comes first. */
export interface Translate {
  (key: string, english: string, params?: MessageParams): string;
  /** The interface language. */
  readonly locale: string;
}

export interface L10nApi {
  /** The interface language: the `locale` setting's value in this workspace. */
  locale(): Promise<string>;
  /** The default language and every locale a bundle covers. */
  locales(): string[];
  /** The texts of `namespace` (a fragment id) in the interface language. */
  translator(namespace: string): Promise<Translate>;
  /** Menu items with their titles translated (each by its contributor's texts). */
  menus<T extends { menu: string; command: string; title: string; source: string }>(
    items: T[],
  ): Promise<T[]>;
}

export const L10n = adapterToken<L10nApi>("l10n/api");

/** Sets the interface language (the User scope unless told), or asks it in a dialog. */
export const SetLanguage = commandToken<
  { locale?: string; scope?: "user" | "workspace" },
  { locale: string }
>("l10n/set-language");

/** A bundle's menu keys from a dictionary by English title: each of `items` (a fragment's
 * `menu()` contributions) whose title `byTitle` translates. */
export const menuTexts = (
  items: readonly { menu: string; command: string; title: string }[],
  byTitle: Readonly<Record<string, string>>,
): Record<string, string> =>
  Object.fromEntries(
    items.flatMap((m) => {
      const text = byTitle[m.title];
      return text ? [[`menus.${m.menu}.${m.command}`, text]] : [];
    }),
  );
