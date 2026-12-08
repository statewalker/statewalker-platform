// The files fragment's texts in the interface language (system.l10n, through the client API):
// `t(key, params, english)` reads the fragment's bundles (fragment.client.jsonc's `l10n` point),
// the English inline text the fallback. Outside a page with the client API installed (the Node
// tests of the pure parts) it gives the English text, filled. Views re-render on `useLanguage`.

import { l10n, translator } from "@statewalker/client.core";
import { setFilesErrorText } from "@statewalker/files.core";
import { useEffect, useState } from "react";

export const FILES_NAMESPACE = "org.statewalker.fragment-files";

const translate = translator(FILES_NAMESPACE);

/** `{name}` in `text` filled from `params`, plainly (no client API). */
export function fill(text: string, params: Readonly<Record<string, unknown>> = {}): string {
  return text.replace(/\{([\w.-]+)\}/g, (all, name: string) =>
    name in params ? String(params[name]) : all,
  );
}

/** This fragment's text of `key` in the interface language; `english` when none is installed. */
export function t(key: string, params: Readonly<Record<string, unknown>> = {}, english = key) {
  try {
    return translate(key, params, english);
  } catch {
    return fill(english, params);
  }
}

/** The text of `key` in another fragment's namespace (an editor's name in Open With). */
export function textOf(namespace: string, key: string, english: string): string {
  try {
    return l10n.text(namespace, key, { fallback: english });
  } catch {
    return english;
  }
}

/** The interface language (`fr`), `en` without the client API. */
export function locale(): string {
  try {
    return l10n.locale();
  } catch {
    return "en";
  }
}

/** Call `listener` after each change of the interface language (not at once). */
export function onLanguage(listener: (locale: string) => void): () => void {
  let last: string | undefined;
  try {
    return l10n.observe((state) => {
      const first = last === undefined;
      const changed = state.locale !== last;
      last = state.locale;
      if (!first && changed) listener(state.locale);
    });
  } catch {
    return () => {};
  }
}

/** The interface language, re-rendering the component when it changes. */
export function useLanguage(): string {
  const [current, setCurrent] = useState(locale);
  useEffect(() => onLanguage(setCurrent), []);
  return current;
}

/** The size units in the interface language (`B`, `KB`, ... ; `o`, `Ko`, ... in French). */
export function sizeUnits(): readonly string[] {
  return [
    t("size.B", {}, "B"),
    t("size.KB", {}, "KB"),
    t("size.MB", {}, "MB"),
    t("size.GB", {}, "GB"),
    t("size.TB", {}, "TB"),
  ];
}

/** The plural categories bundles give texts for (English uses `one` and `other`). */
export const PLURALS = ["one", "few", "many", "other"] as const;

/**
 * A counted text: `<key>.<category>` for `count` in the interface language (`Intl.PluralRules`),
 * `{count}` filled; English's `one`/`other` the fallback.
 */
export function tp(
  key: string,
  count: number,
  english: { readonly one: string; readonly other: string },
  params: Readonly<Record<string, unknown>> = {},
): string {
  const category = new Intl.PluralRules(locale()).select(count);
  const known = (PLURALS as readonly string[]).includes(category) ? category : "other";
  return t(
    `${key}.${known}`,
    { ...params, count },
    category === "one" ? english.one : english.other,
  );
}

/** A name in quotation marks, as the interface language writes them (`“a.md”`, `« a.md »`). */
export function quote(name: string): string {
  return t("quote", { name }, "“{name}”");
}

// The refusals @statewalker/files.core makes (`FilesError`) read in the interface language.
setFilesErrorText(t);
