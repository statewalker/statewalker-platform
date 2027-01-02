// The languages a person chooses among. A command takes any that has a name.

export const LANGUAGES = (
  "af ar az be bg bn bs ca cs cy da de el en es et eu fa fi fr ga gl gu he hi hr hu hy id is it ja ka " +
  "kk km kn ko lt lv mk ml mn mr ms my nb ne nl pa pl pt pt-BR ro ru si sk sl sq sr sv sw ta te th tl " +
  "tr uk ur uz vi zh-Hans zh-Hant"
).split(" ");

/** The name of a language in `locale`; undefined when `code` is none. */
export function languageName(code: string, locale = "en"): string | undefined {
  try {
    const [its] = Intl.getCanonicalLocales(code);
    const name = its && new Intl.DisplayNames([locale, "en"], { type: "language" }).of(its);
    if (!name || name === its) return undefined;
    return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
  } catch {
    return undefined;
  }
}

/** The languages by their names, as people look for them. */
export const named = (locale: string) =>
  LANGUAGES.map((value) => ({ value, label: languageName(value, locale) ?? value })).sort((a, b) =>
    a.label.localeCompare(b.label, locale),
  );

/** A document's name without its extension and without the language it says at its end. */
export const withoutLanguage = (stem: string) => {
  const its = /^(.+)[._-]([a-z]{2}(?:-[A-Za-z]{2,4})?)$/.exec(stem);
  return its && LANGUAGES.includes(its[2] as string) ? (its[1] as string) : stem;
};
