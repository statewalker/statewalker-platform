// The components' texts: a `label(key, params, english)` function prop gives each one in the
// interface language (the files fragment passes its `t`); English, placeholders filled, by default.

/** The text of `key` with `params` in the interface language, `english` the fallback. */
export type Label = (
  key: string,
  params: Readonly<Record<string, unknown>>,
  english: string,
) => string;

/** English, `{name}` placeholders filled from `params`. */
export const englishLabel: Label = (_key, params, english) =>
  english.replace(/\{([\w.-]+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
