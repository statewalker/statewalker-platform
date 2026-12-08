// The S3 fragment's texts in the interface language (system.l10n through the client API): its
// bundles in fragment.client.jsonc's `l10n` extensions, the English inline text the fallback.
// Without the client API (the Node tests) the English text, filled.
import { l10n, translator } from "@statewalker/client.core";
import { useEffect, useState } from "react";

export const S3 = "org.statewalker.fragment-s3";

const translate = translator(S3);

function fill(text: string, params: Readonly<Record<string, unknown>>): string {
  return text.replace(/\{([\w.-]+)\}/g, (all, name: string) =>
    name in params ? String(params[name]) : all,
  );
}

/** This fragment's text of `key`; `english`, filled, without the client API. */
export function t(key: string, params: Readonly<Record<string, unknown>> = {}, english = key) {
  try {
    return translate(key, params, english);
  } catch {
    return fill(english, params);
  }
}

/** Call `listener` after each change of the interface language. */
export function onLanguage(listener: () => void): () => void {
  let last: string | undefined;
  try {
    return l10n.observe((state) => {
      const changed = last !== undefined && state.locale !== last;
      last = state.locale;
      if (changed) listener();
    });
  } catch {
    return () => {};
  }
}

/** Re-render on a language change. */
export function useLanguage(): void {
  const [, setTick] = useState(0);
  useEffect(() => onLanguage(() => setTick((n) => n + 1)), []);
}
