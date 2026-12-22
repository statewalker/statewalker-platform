// The page's direction from its language (statewalker-root ADR rtl-and-white-labelling, decision
// 1): `dir` beside `lang` on the document, read from `Intl.Locale`'s text info; where the browser
// has none (Firefox), from a fixed list of the right-to-left languages. No reload, no setting.

import { DirectionProvider } from "@statewalker/core.ui.view-shadcn";
import { createElement, type ReactElement, type ReactNode, useEffect } from "react";

export type TextDirection = "ltr" | "rtl";

/** The right-to-left languages, where `Intl.Locale` gives no text info. */
const RTL_LANGUAGES = new Set(["ar", "he", "iw", "fa", "ur"]);

type TextInfo = { direction?: string };

/** The direction a locale is written in: `"rtl"` or `"ltr"` (also for a tag that is not one). */
export function textDirection(locale: string): TextDirection {
  let tag: Intl.Locale;
  try {
    tag = new Intl.Locale(locale);
  } catch {
    return "ltr";
  }
  // `getTextInfo()` in the standard; `textInfo`, a getter, in older engines (Node 24, Chrome < 130)
  const info = tag as Intl.Locale & { getTextInfo?: () => TextInfo; textInfo?: TextInfo };
  const direction = info.getTextInfo?.().direction ?? info.textInfo?.direction;
  if (direction === "rtl" || direction === "ltr") return direction;
  return RTL_LANGUAGES.has(tag.language) ? "rtl" : "ltr";
}

/** Sets `lang` and `dir` on the document for the page's locale, again each time it changes. */
export function useDocumentLocale(locale: string): void {
  useEffect(() => {
    const html = document.documentElement;
    html.lang = locale;
    html.dir = textDirection(locale);
  }, [locale]);
}

/** The page's language and direction: `lang` and `dir` on the document, and the direction Radix's
 * primitives (menus and submenus, tabs, toolbars) take, which do not read the document's
 * (statewalker-root#914). */
export function PageDirection({
  locale,
  children,
}: {
  locale: string;
  children?: ReactNode;
}): ReactElement {
  useDocumentLocale(locale);
  return createElement(DirectionProvider, { dir: textDirection(locale) }, children);
}
