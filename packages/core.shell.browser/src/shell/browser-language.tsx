// The page's texts while no workspace is there to send them (workbench.tsx, `PageTexts`): the pages
// for signing in, and what is said when the page can't start. In the browser's language, where the
// workbench is translated into it; its texts are loaded for these pages alone.

import { type Contribution, declaredContributions } from "@statewalker/core.sdk";
import { type ReactNode, useEffect, useState } from "react";
import { PageDirection } from "./direction.js";
import { PageTexts } from "./workbench.js";

interface Spoken {
  locale: string;
  texts: Record<string, string>;
}
const ENGLISH: Spoken = { locale: "en", texts: {} };

const primary = (tag: string) => tag.toLowerCase().split("-")[0] as string;

/** The first of the browser's `languages` that the page speaks, with its texts. */
export async function spokenHere(languages: readonly string[]): Promise<Spoken> {
  if (!languages.length || primary(languages[0] as string) === "en") return ENGLISH;
  const { default: sidecar } = await import("@statewalker/system.workbench/l10n");
  const spoken = (declaredContributions(sidecar) ?? []).filter(
    (c): c is Extract<Contribution, { kind: "messages" }> => c.kind === "messages",
  );
  for (const tag of languages) {
    if (primary(tag) === "en") return ENGLISH;
    const found = spoken.find((c) => c.locale === primary(tag));
    if (found) return { locale: found.locale, texts: { ...found.messages } };
  }
  return ENGLISH;
}

/** Draws `children` in the browser's language, once its texts are here; in English when they can't
 * be had. */
export function InBrowserLanguage({ children }: { children: ReactNode }) {
  const [spoken, setSpoken] = useState<Spoken>();
  useEffect(() => {
    let gone = false;
    spokenHere(navigator.languages ?? [navigator.language])
      .catch(() => ENGLISH)
      .then((found) => {
        if (!gone) setSpoken(found);
      });
    return () => {
      gone = true;
    };
  }, []);
  if (!spoken) return null;
  return (
    <PageDirection locale={spoken.locale}>
      <PageTexts.Provider value={spoken}>{children}</PageTexts.Provider>
    </PageDirection>
  );
}
