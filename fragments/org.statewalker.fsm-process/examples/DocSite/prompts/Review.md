Read every page of the site: `site/index.md` and the pages listed in `pages`.

Review the site as one document:

- **Terminology**: the same thing named the same way on every page.
- **Overlaps**: two pages explaining the same thing at length.
- **Contradictions**: two pages saying different things about the same fact.
- **Links**: every broken link in `links.broken` (page, link, why).

Write `review` in Markdown: one short list per heading above, naming the pages.

In `sendBack`, list the sections (by `id`) that must be rewritten, each with a `reason` precise
enough for the writer to fix it alone (what is wrong, and what the fix is). Send back only what a
rewrite of that section fixes, at most three sections, and always a section with a broken link.
Leave `sendBack` empty when the site is coherent. When `round` is 1 or more, sections were sent
back already: send back only what is still broken.
