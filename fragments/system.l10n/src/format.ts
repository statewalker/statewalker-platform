// `{name}` filled with Intl, and locale tags. COPIED from statewalker-platform
// fragments/system.l10n/src/format.ts (formatMessage, formatValue) and src/l10n.ts
// (canonicalLocale, localeChain), MIT; canonicalLocale gives undefined instead of throwing.

import type { MessageParams } from "./api.js";

/**
 * `text` with each `{name}` replaced by `params.name`, formatted for `locale` with `Intl`: a
 * number by `Intl.NumberFormat`, a `Date` by `Intl.DateTimeFormat`, an array of strings by
 * `Intl.ListFormat`, anything else as a string. A placeholder without a value stays as written.
 */
export function formatMessage(text: string, params: MessageParams = {}, locale?: string): string {
  return text.replace(/\{([\w.-]+)\}/g, (whole, name: string) => {
    const value = params[name];
    if (value === undefined) return whole;
    return formatValue(value, locale);
  });
}

const formats = new Map<string, unknown>();
/** The `kind` of Intl format for `locale`, made once: making one takes far longer than using it. */
function kept<T>(kind: string, locale: string | undefined, make: () => T): T {
  const key = `${kind} ${locale ?? ""}`;
  const format = (formats.get(key) as T | undefined) ?? make();
  formats.set(key, format);
  return format;
}

/** One value as `formatMessage` writes it. */
export function formatValue(value: unknown, locale?: string): string {
  try {
    if (typeof value === "number" || typeof value === "bigint")
      return kept("number", locale, () => new Intl.NumberFormat(locale)).format(value);
    if (value instanceof Date)
      return kept("date", locale, () => new Intl.DateTimeFormat(locale)).format(value);
    if (Array.isArray(value) && value.every((v) => typeof v === "string"))
      return kept("list", locale, () => new Intl.ListFormat(locale)).format(value);
  } catch {
    // A locale or a value Intl refuses (an invalid date): written as a string below.
  }
  return String(value);
}

/** `fr-ca` → `fr-CA`; undefined when it is not a language tag. */
export function canonicalLocale(locale: string): string | undefined {
  try {
    return Intl.getCanonicalLocales(locale)[0];
  } catch {
    return undefined;
  }
}

/** `fr-CA` → `["fr-CA", "fr"]`: the locale, then each shorter prefix. */
export function localeChain(locale: string): string[] {
  const parts = locale.split("-");
  const chain: string[] = [];
  for (let n = parts.length; n > 0; n--) chain.push(parts.slice(0, n).join("-"));
  return chain;
}

/** A locale's name in `inLocale` ("fr" in "fr": "Français"), capitalised; the tag when unknown.
 * After apps/files fragments/system.files/client/language.ts `languageName`. */
export function languageName(tag: string, inLocale: string = tag): string {
  try {
    const name = new Intl.DisplayNames([inLocale], { type: "language" }).of(tag) ?? tag;
    return name.charAt(0).toLocaleUpperCase(inLocale) + name.slice(1);
  } catch {
    return tag;
  }
}
