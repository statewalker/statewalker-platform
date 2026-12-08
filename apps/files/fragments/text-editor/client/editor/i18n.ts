// The editors' texts in the interface language (system.l10n, through the client API), shared by
// the text editor, Markdown, PortableText and the image viewer (each bundles its copy):
// `textIn(fragment)` gives a fragment's `t(key, params, english)`, the English inline text the
// fallback; outside a page with the client API (Node tests) the English text, filled.
// `useLanguage` re-renders a view when the language changes.
import { l10n } from "@statewalker/client.core";
import { useEffect, useState } from "react";

export type Params = Readonly<Record<string, unknown>>;
export type Translate = (key: string, params?: Params, english?: string) => string;

/** `{name}` in `text` filled from `params`, plainly (no client API). */
export function fill(text: string, params: Params = {}): string {
  return text.replace(/\{([\w.-]+)\}/g, (all, name: string) =>
    name in params ? String(params[name]) : all,
  );
}

/** A fragment's texts: its bundles' `key` in the interface language, `english` the fallback. */
export function textIn(namespace: string): Translate {
  return (key, params = {}, english = key) => {
    try {
      return l10n.text(namespace, key, { params, fallback: english });
    } catch {
      return fill(english, params);
    }
  };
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

/** A number formatted for the interface language (`1,5` in French). */
export function formatNumber(value: number, digits = 0, tag = locale()): string {
  return new Intl.NumberFormat(tag, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}
