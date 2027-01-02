// What the page shows while the application opens: its name and a turning ring, in the page's HTML
// (every application's web/index.html), there before any script or style. React takes its place with
// the first thing it draws in `#root`. The page keeps here the colours and the words it was drawn in,
// for the next time it opens: until the runtime answers, nothing else tells them.

const box = () => document.querySelector<HTMLElement>("[data-opening]");

/** Whether nothing was drawn yet in the page's root but this. */
export const isOpening = (root: HTMLElement): boolean => {
  const shown = box();
  return !root.hasChildNodes() || (!!shown && root.contains(shown));
};

/** Something else has the page meanwhile (the sign-in): true takes it out of sight, false shows it
 * again. */
export function hideOpening(hidden: boolean): void {
  const shown = box();
  if (shown) shown.hidden = hidden;
}

/** As the page's HTML finds it: by the application the address names, its runtime, or neither. */
const keyOf = ({ hash, search }: Pick<Location, "hash" | "search">) =>
  `statewalker.opening:${/^#app=([\w-]+)$/.exec(hash)?.[1] ?? new URLSearchParams(search).get("runtime") ?? ""}`;

/** What is said while it opens: at once, after some seconds, and when the script did not load. */
export interface OpeningWords {
  opening: string;
  slow: string;
  failed: string;
}

/** Keeps how the page looks now, and `words` in its language. */
export function keepOpening(words: OpeningWords): void {
  const style = getComputedStyle(document.documentElement);
  const colour = (name: string) => style.getPropertyValue(name).trim();
  try {
    const kept = JSON.stringify({
      page: colour("--background"),
      text: colour("--foreground"),
      accent: colour("--primary"),
      words,
    });
    localStorage.setItem(keyOf(location), kept);
    // the address without its ID opens the same one the next time
    localStorage.setItem(keyOf({ hash: "", search: location.search }), kept);
  } catch {
    // storage refused: the next time opens in the HTML's own colours and words
  }
}
