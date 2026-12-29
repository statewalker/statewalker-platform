// The styles of an installed client half, `client.css` (ADR fragment-archives-in-git-repositories,
// point 8): the page was built without the fragment, so its own stylesheet lacks the fragment's
// utilities. Made by Tailwind from the class names in the built client half, whichever builder built
// it. The page puts it in, and marks the fragment's elements (`data-fragment="<id>"`).
//
// - Its rules hold inside the fragment's elements alone (`@scope`), and stop at another fragment's:
//   a page's `md:hidden` elsewhere is not overruled by the fragment's `flex`.
// - The shared components a fragment uses are drawn inside its elements, so their classes come along,
//   in Tailwind's order: with the fragment's utilities alone, its `hidden` would overrule the
//   `md:flex` of a shared component, which only the page's stylesheet has.
// - Colours and sizes stay the page's: the theme is by reference, its values only a fallback.

import type { BuiltModule } from "./archive.js";

/** The attribute of the elements a fragment's styles are for. */
export const FRAGMENT_ATTRIBUTE = "data-fragment";
/** The package whose components a fragment draws with. */
export const COMPONENTS_PACKAGE = "@statewalker/core.ui.view-shadcn";

/** Reads a stylesheet that another one imports. */
export type LoadStylesheet = (
  id: string,
  base: string,
) => Promise<{ path: string; base: string; content: string }>;

/** What a builder brings: Tailwind, and the platform's texts. */
export interface StyleSources {
  /** `compile` of the package `tailwindcss`. */
  compile(
    css: string,
    options: { base: string; loadStylesheet: LoadStylesheet },
  ): Promise<{ build(candidates: string[]): string }>;
  /** `tailwindcss/theme.css`. */
  theme: string;
  /** `@statewalker/core.ui.view-shadcn/theme.css`: the page's names of its colours and sizes. */
  tokens: string;
  /** The class names of the shared components (`classCandidates` of their modules). */
  components: readonly string[];
}

/** The package's own stylesheet, its export `./styles.css`, relative to its folder. */
export function ownStyles(exports: Record<string, unknown> | undefined): string | undefined {
  const entry = exports?.["./styles.css"];
  const file =
    typeof entry === "string" ? entry : (entry as { default?: unknown } | undefined)?.default;
  return typeof file === "string" ? file.replace(/^\.\//, "") : undefined;
}

/** The words of `code` that may be class names: Tailwind makes rules of those it knows. */
export function classCandidates(code: string): string[] {
  const found = new Set<string>();
  const text = code.replace(/\\(["'`])/g, "$1");
  // twice: a class may hold a quote (`data-[state='open']:flex`)
  for (const separator of [/[\s"'`;{}]+/, /[\s"`;{}]+/])
    for (const word of text.split(separator))
      if (word.length < 200 && /^[-!@[*a-z]/.test(word)) found.add(word);
  return [...found].sort();
}

const THEME = "statewalker:theme.css";

/** The `client.css` of the fragment `id`, whose client half is `client`. `own`: the package's own
 * stylesheet (`ownStyles`), which `load` reads, with what it imports; it goes in as it is. */
export async function clientStyles(
  sources: StyleSources,
  o: { id: string; client: BuiltModule; own?: string; load?: LoadStylesheet },
): Promise<BuiltModule> {
  const { id, client, own, load } = o;
  const element = `[${FRAGMENT_ATTRIBUTE}="${id}"]`;
  const styles = await sources.compile(
    [
      "@layer theme, base, components, utilities;",
      ...(own ? [`@import ${JSON.stringify(`./${own}`)};`] : []),
      `@import ${JSON.stringify(THEME)} theme(reference);`,
      sources.tokens,
      `@layer utilities { @scope (${element}) to (:scope [${FRAGMENT_ATTRIBUTE}]:not(${element})) { @tailwind utilities; } }`,
    ].join("\n"),
    {
      base: "/",
      loadStylesheet: async (name, base) => {
        if (name === THEME) return { path: name, base, content: sources.theme };
        if (!load) throw new Error(`${id}: its styles import ${name}, which can't be read`);
        return load(name, base);
      },
    },
  );
  const candidates = [
    ...classCandidates(client.code),
    ...(client.imports.includes(COMPONENTS_PACKAGE) ? sources.components : []),
  ];
  return { code: `${styles.build(candidates)}\n`, imports: [], optional: [] };
}
