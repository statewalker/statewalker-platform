// The wiki's citations as pure functions (wiki.core's citation form): a citation names a section
// as `[[/<path>#<section>]]`, its path relative to the wiki. Its sections, their index and their
// ranking are the search fragment's (statewalker/statewalker-root#862): a section is one of its
// blocks, and a section's key is its block's.

/** The files of a wiki its search covers: Markdown and text. */
export const WIKI_EXTENSIONS = ["md", "markdown", "txt", "text"];

const TEXT = new RegExp(`\\.(${WIKI_EXTENSIONS.join("|")})$`, "i");

/** Whether a file of the wiki is one of its documents: Markdown and text, never under a dot
 * folder. */
export const indexable = (path: string) =>
  TEXT.test(path) && !path.split("/").some((part) => part.startsWith("."));

/** A section's citation: `[[/<path>#<key>]]`, its path relative to the wiki. */
export const citation = (path: string, key: string) => `[[/${path}${key ? `#${key}` : ""}]]`;

/** The citations a text holds, in order. */
export const parseCitations = (text: string): { path: string; key: string }[] =>
  [...text.matchAll(/\[\[\/([^\]#]+)(?:#([^\]]*))?\]\]/g)].map((m) => ({
    path: m[1] ?? "",
    key: m[2] ?? "",
  }));
