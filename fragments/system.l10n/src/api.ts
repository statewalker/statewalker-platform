// The l10n fragment's public contract: the interface language and the texts in it. The language
// is a setting (`system.l10n/locale`, set in the User scope: the profile), so it follows the
// user across their runtimes; the runtime writes every view object, menu and dialog in it.
//
// A fragment's languages are its sidecar: `defineSidecar({ of, locales, assets })`, the fragment
// `<id>.l10n` with a <locale>.json each, its package's ./l10n entry (fragments/system.explorer/src/l10n/), loaded
// by any runtime that has the main fragment; one language can also ship alone (`<id>.l10n-<locale>`). A fragment may also contribute bundles itself with
// `messages(locale, texts)`, or translate another's (a language pack: `messages(locale, texts,
// namespace)`, which only fills what the owner and its sidecars leave). English is the inline
// text at each use. The chrome derives the keys of what fragments contribute, in
// the contributor's namespace:
//   menus.<menu>.<command>                 a menu item's title
//   menus.<menu>.title                     a menu bar menu's title (the workbench's)
//   menuGroups.<menu>.<id>                 a menu group's title
//   settings.<key>.title | .description    a setting (`key` without the fragment id)
//   settings.<key>.choices.<value>         a choice's label
//   settingsGroups.<id>.title | .description
//   page.<…>                               the page's own texts (the workbench's)
// Any other key is the fragment's own, read with `translator(namespace)`.

import { declare } from "@statewalker/core.sdk";

export const ID = "system.l10n";
const { adapter, key } = declare(ID);
/** The interface language's setting: a BCP 47 tag ("fr", "pt-BR"). */
export const LOCALE_SETTING = key("locale");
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
  /** Menu items with their titles translated (each by its contributor's texts) and their
   * "asset:<file>" icons turned into URLs. */
  menus<T extends { menu: string; command: string; title: string; source: string; icon?: string }>(
    items: T[],
  ): Promise<T[]>;
  /** Menu groups with their titles translated (each by its contributor's texts). */
  menuGroups<T extends { menu: string; id: string; title?: string; source: string }>(
    groups: T[],
  ): Promise<T[]>;
  /** The URL of `namespace`'s asset `file` in the interface language, relative to the page's
   * modules (as a client half's `module` is: web/build/): a
   * sidecar's file for the language's chain, else the fragment's own; undefined when none has it. */
  asset(namespace: string, file: string): Promise<string | undefined>;
  /** `tag` as a canonical BCP 47 tag ("fr-ca" -> "fr-CA"), or undefined if it is none. */
  canonical(tag: string): string | undefined;
  /** A language's name in itself ("français"), the way a person who reads only it finds it. */
  languageName(tag: string): string;
}

export const L10n = adapter<L10nApi>("api");
