// The `L10n` adapter: the interface language from the settings, and a namespace's texts in it
// from the registry's bundles. Resolution after system.l10n (its README, "Resolution"): for each
// locale of the language's chain (`fr-CA`, then `fr`, then the default `en`), the namespace's own
// bundles, then language packs' (another fragment's bundle naming this namespace); then the
// inline English; the owner's
// text always wins over a pack's. Plurals (not in system.l10n): with a numeric `count`, the key's
// `Intl.PluralRules` form comes first (`items.few`: "{count} элемента").

import type { Bundle } from "../../src/model/registry.ts";
import { Settings } from "../../src/model/runtime-api.ts";
import type { Workspace } from "../../src/model/workspace.ts";
import {
  DEFAULT_LOCALE,
  type L10nApi,
  LOCALE_SETTING,
  type MessageParams,
  type Translate,
} from "./api.ts";
import { canonicalLocale, formatMessage, localeChain } from "./format.ts";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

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
    return [
      ...here.filter((b) => b.source === namespace),
      ...here.filter((b) => b.source !== namespace),
    ];
  });
  const find = (key: string) => tiers.find((b) => key in b.messages)?.messages[key];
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

  async menus<T extends { menu: string; command: string; title: string; source: string }>(
    items: T[],
  ) {
    const locale = await this.locale();
    const bundles = this.#workspace.registry.bundles();
    const bySource = new Map<string, Translate>();
    const t = (source: string) => {
      const found = bySource.get(source) ?? translator(bundles, source, locale);
      bySource.set(source, found);
      return found;
    };
    return items.map((item) => ({
      ...item,
      title: t(item.source)(`menus.${item.menu}.${item.command}`, item.title),
    }));
  }
}
