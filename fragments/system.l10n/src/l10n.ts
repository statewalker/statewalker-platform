// The `L10n` adapter: the interface language from the settings, and a namespace's texts in it
// from the registry's bundles. Resolution after system.l10n (its README, "Resolution"): for each
// locale of the language's chain (`fr-CA`, then `fr`, then the default `en`), the namespace's own
// bundles (its fragment's and its sidecars'), then language packs' (another fragment's bundle
// naming this namespace); then the inline English. The owner's text always wins over a pack's, and
// the application's messages (`Application.messages`, statewalker-root#916) over the owner's. A
// protected text (core.sdk's `isProtectedKey`: the vault's, consent, access, permissions) is
// translated, never reworded: in the default language (regional English too) only the fragment's
// own text counts, in another language neither the application's messages. Plurals (not in system.l10n): with a numeric `count`, the key's
// `Intl.PluralRules` form comes first (`items.few`: "{count} элемента").

import type { Assets, Bundle, Workspace } from "@statewalker/core.sdk";
import { isProtectedKey, Settings } from "@statewalker/core.sdk";
import {
  DEFAULT_LOCALE,
  type L10nApi,
  LOCALE_SETTING,
  type MessageParams,
  type Translate,
} from "./api.js";
import { canonicalLocale, formatMessage, languageName, localeChain } from "./format.js";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** A tag's language: `en` of `en-US`. */
const languageOf = (tag: string) => tag.split(/[-_]/)[0] ?? tag;

/** `namespace`'s texts in `locale`, from `bundles`. */
export function translator(bundles: readonly Bundle[], namespace: string, locale: string) {
  // the language, then the default one: an English bundle may give what one inline text cannot
  // (plural forms: `items.one`)
  const chain = [...localeChain(locale), DEFAULT_LOCALE].filter(
    (l, i, all) => all.findIndex((x) => same(x, l)) === i,
  );
  const ours = bundles.filter((b) => b.namespace === namespace);
  const tiers = chain.flatMap((l) => {
    const here = ours.filter((b) => same(b.locale, l));
    // the owner's texts by rank (single-locale sidecar, multi-locale sidecar, the fragment's own),
    // then packs'
    const owned = here.filter((b) => b.owner).sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0));
    return [...owned, ...here.filter((b) => !b.owner)];
  });
  // a protected text: translated (the owner's texts, a pack's in another language), never
  // reworded (the application's, or in the default language, regional English included, anything
  // but the fragment's own text: its sidecars', a pack's)
  const rewords = (b: Bundle) =>
    b.application || (same(languageOf(b.locale), DEFAULT_LOCALE) && (!b.owner || !!b.rank));
  const find = (key: string) =>
    tiers.find((b) => key in b.messages && !(isProtectedKey(key) && rewords(b)))?.messages[key];
  const plural = new Intl.PluralRules(locale);
  // with a numeric `count`, `key.one` / `key.few` / `key.many` / `key.other` first
  const t = (key: string, english: string, params?: MessageParams) => {
    const count = params?.count;
    const text =
      (typeof count === "number" ? find(`${key}.${plural.select(count)}`) : undefined) ??
      find(key) ??
      english;
    return formatMessage(text, params, locale);
  };
  return Object.assign(t, { locale }) as Translate;
}

/** The URL (relative to the page) of `namespace`'s asset `file` in `locale`: the file of a
 * sidecar for a locale of the chain (`fr-CA`, then `fr`), a single-locale sidecar's before a
 * multi-locale one's, else the fragment's own. */
export function assetUrl(
  assets: readonly Assets[],
  namespace: string,
  file: string,
  locale: string,
): string | undefined {
  const ours = assets.filter((a) => a.namespace === namespace && a.files.includes(file));
  const found =
    localeChain(locale)
      .map((l) => {
        const here = ours.filter((a) => a.locale && same(a.locale, l));
        // a single-locale sidecar's file wins over a multi-locale one's (in its `dir`)
        return here.find((a) => !a.dir) ?? here[0];
      })
      .find(Boolean) ?? ours.find((a) => !a.locale);
  return found && `fragments/${found.source}/assets/${found.dir ? `${found.dir}/` : ""}${file}`;
}

export class WorkspaceL10n implements L10nApi {
  #workspace: Workspace;

  constructor(workspace: Workspace) {
    this.#workspace = workspace;
  }

  async locale() {
    const value = await this.#workspace.require(Settings).get(LOCALE_SETTING);
    return canonicalLocale(String(value ?? "")) ?? DEFAULT_LOCALE;
  }

  locales() {
    const tags = [DEFAULT_LOCALE];
    for (const b of this.#workspace.registry.bundles()) {
      const tag = canonicalLocale(b.locale);
      if (tag && !tags.some((t) => same(t, tag))) tags.push(tag);
    }
    return tags;
  }

  async translator(namespace: string) {
    return translator(this.#workspace.registry.bundles(), namespace, await this.locale());
  }

  async asset(namespace: string, file: string) {
    return assetUrl(this.#workspace.registry.assets(), namespace, file, await this.locale());
  }

  canonical(tag: string) {
    return canonicalLocale(tag);
  }

  languageName(tag: string) {
    return languageName(tag);
  }

  async menus<
    T extends {
      menu: string;
      command: string;
      title: string;
      source: string;
      icon?: string;
      keywords?: readonly string[];
    },
  >(items: T[]) {
    const locale = await this.locale();
    const bundles = this.#workspace.registry.bundles();
    const assets = this.#workspace.registry.assets();
    const bySource = new Map<string, Translate>();
    const t = (source: string) => {
      const found = bySource.get(source) ?? translator(bundles, source, locale);
      bySource.set(source, found);
      return found;
    };
    return items.map((item) => ({
      ...item,
      title: t(item.source)(`menus.${item.menu}.${item.command}`, item.title),
      // the words of its language first; the English ones find it in every language
      ...(item.keywords
        ? {
            keywords: [
              ...t(item.source)(`keywords.${item.command}`, "").split(/,\s*/).filter(Boolean),
              ...item.keywords,
            ],
          }
        : {}),
      ...(item.icon?.startsWith("asset:")
        ? { icon: assetUrl(assets, item.source, item.icon.slice(6), locale) }
        : {}),
    }));
  }

  async menuGroups<T extends { menu: string; id: string; title?: string; source: string }>(
    groups: T[],
  ) {
    return Promise.all(
      groups.map(async (group) =>
        group.title
          ? {
              ...group,
              title: (await this.translator(group.source))(
                `menuGroups.${group.menu}.${group.id}`,
                group.title,
              ),
            }
          : group,
      ),
    );
  }
}
