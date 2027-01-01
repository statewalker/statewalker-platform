// The site around a notebook's text (statewalker/statewalker-root#1159): the menu of its notebooks,
// the page's outline, and its styles. Plain text in, HTML out, with no compiler: the runtime half
// makes the index of a site that has none with it.

import { NOTEBOOK_KIT, type NotebooksConfig, type PageUrls, type SiteEntry } from "./api.js";
import { hrefOf, pagePath, placed, relativeTo } from "./names.js";
import { SEARCH_BOX, SEARCH_SCRIPT } from "./search.js";

/** An entry of the menu: a page, or a group of them. */
export interface MenuItem {
  title: string;
  /** The page's path in the site. */
  page?: string;
  items?: MenuItem[];
}
export interface Site {
  title: string;
  menu: MenuItem[];
}
export interface Heading {
  id: string;
  /** 2 or 3. */
  level: number;
  /** As HTML. */
  title: string;
}

export const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const isIndex = (page: string) => /(^|\/)index\.html$/.test(page);
/** "sales-reports" → "Sales reports" */
const named = (folder: string) => {
  const words = folder.replace(/[-_]+/g, " ").trim() || folder;
  return words[0]?.toUpperCase() + words.slice(1);
};

/** The menu of a site by its folders: in each its index, its pages by name, then its folders. */
export function menuOf(pages: readonly { page: string; title: string }[], folder = ""): MenuItem[] {
  const own = pages.filter(({ page }) => !page.slice(folder.length).includes("/"));
  const folders = new Set(
    pages.flatMap(({ page }) => {
      const [name, ...rest] = page.slice(folder.length).split("/");
      return rest.length && name ? [name] : [];
    }),
  );
  const byName = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
  return [
    ...own
      .sort((a, b) => Number(isIndex(b.page)) - Number(isIndex(a.page)) || byName(a.page, b.page))
      .map(({ page, title }) => ({ title, page })),
    ...[...folders].sort(byName).map((name): MenuItem => {
      const at = `${folder}${name}/`;
      const items = menuOf(
        pages.filter(({ page }) => page.startsWith(at)),
        at,
      );
      return { title: named(name), items };
    }),
  ];
}

/** The menu the manifest chose: pages by their paths, with or without their ending. */
function chosen(entries: readonly SiteEntry[], pages: ReadonlyMap<string, string>): MenuItem[] {
  return entries.flatMap((entry): MenuItem[] => {
    const { name, path, pages: its } = typeof entry === "string" ? { path: entry } : entry;
    if (Array.isArray(its)) return [{ title: name ?? "", items: chosen(its, pages) }];
    if (typeof path !== "string") return [];
    const at = path.replace(/^\/+/, "");
    const page = [pagePath(at), `${at}.html`, `${at.replace(/\/$/, "")}/index.html`].find((p) =>
      pages.has(p),
    );
    return page ? [{ title: name ?? pages.get(page) ?? page, page }] : [];
  });
}

export function siteOf(
  project: string,
  { title, pages: entries }: NotebooksConfig,
  pages: readonly { page: string; title: string }[],
): Site {
  if (Array.isArray(entries)) {
    const menu = chosen(entries, new Map(pages.map(({ page, title }) => [page, title])));
    if (menu.length) return { title: title || project, menu };
  }
  const menu = menuOf(pages);
  // the one folder of all the notebooks (`notebooks/`) says nothing: no group for it
  const [only] = menu;
  return { title: title || project, menu: (menu.length === 1 && only?.items) || menu };
}

function menuHtml(menu: readonly MenuItem[], here: string): string {
  const items = menu.map(({ title, page, items }) => {
    if (items) return `<li><span>${escapeHtml(title)}</span>${menuHtml(items, here)}</li>`;
    const at = page ?? "";
    const current = at === here ? ' aria-current="page"' : "";
    return `<li><a href="${escapeHtml(hrefOf(relativeTo(here, at)))}"${current}>${escapeHtml(title)}</a></li>`;
  });
  return `<ul>${items.join("")}</ul>`;
}

const count = (menu: readonly MenuItem[]): number =>
  menu.reduce((n, { items }) => n + (items ? count(items) : 1), 0);

/** notebook-kit's styles, its inputs' (the CDN's module of them brings none), and its themes for a
 * light and a dark page; or the stylesheet the manifest names. */
const KIT_STYLES = [
  ["styles/index"],
  ["runtime/stdlib/inputs"],
  ["styles/theme-air", "light"],
  ["styles/theme-near-midnight", "dark"],
] as const;
type Styles = Pick<PageUrls, "cdn" | "origin" | "styles">;
const kitStyle = (cdn: string, name: string) => `${cdn}${NOTEBOOK_KIT}/dist/src/${name}.css`;

/** The addresses of the style sheets that pages link. */
export const stylesOf = ({ cdn, styles }: Styles): string[] =>
  styles ? [styles] : KIT_STYLES.map(([name]) => kitStyle(cdn, name));

export function stylesHtml(page: string, urls: Styles): string {
  const { cdn, styles } = urls;
  const link = (href: string, media = "") =>
    `<link rel="stylesheet" href="${escapeHtml(href)}"${media && ` media="(prefers-color-scheme: ${media})"`}>`;
  if (styles) return link(placed(page, styles, urls));
  return KIT_STYLES.map(([name, media]) =>
    link(placed(page, kitStyle(cdn, name), urls), media),
  ).join("\n");
}

const STYLES = `
:root { color-scheme: light dark; }
body { margin: 0; padding: 0; }
.site { display: grid; gap: 0 2rem; max-width: 84rem; margin: 0 auto; padding: 1.5rem; box-sizing: border-box; }
.site > main { min-width: 0; }
.site > main > * { max-width: 100%; }
.site nav { font: 14px/1.5 var(--sans-serif, system-ui, sans-serif); }
.site nav ul { list-style: none; margin: 0; padding: 0; }
.site nav ul ul { padding-left: .75rem; margin-bottom: .5rem; }
.site nav a { display: block; padding: .25rem 0; color: inherit; overflow-wrap: anywhere; }
.site nav a[aria-current] { font-weight: 600; color: var(--theme-foreground-focus, LinkText); }
.site nav li > span { display: block; padding-top: .75rem; opacity: .7; }
.site summary { cursor: pointer; font-weight: 600; padding: .25rem 0; }
.site .menu { margin-bottom: 1rem; }
.site .search { position: relative; margin-bottom: .5rem; }
.site .search input { width: 100%; box-sizing: border-box; padding: .375rem .5rem; font: inherit; color: inherit; background: transparent; border: 1px solid color-mix(in srgb, currentColor 30%, transparent); border-radius: .375rem; }
.site .search ol { list-style: none; margin: .25rem 0 0; padding: 0; }
.site .search li a { padding: .375rem .5rem; border-radius: .375rem; }
.site .search li a:hover, .site .search li a:focus-visible { background: color-mix(in srgb, currentColor 10%, transparent); }
.site .search small { display: block; opacity: .75; }
.site .outline { display: none; }
.site .outline .deeper { padding-left: .75rem; }
.site pre { overflow-x: auto; max-width: 100%; box-sizing: border-box; margin-inline: 0; }
.site .cite { padding: 0 .3em; border-radius: .25rem; background: color-mix(in srgb, currentColor 10%, transparent); font-size: .7em; vertical-align: super; text-decoration: none; }
.site li:target { background: color-mix(in srgb, currentColor 10%, transparent); }
.cell { margin: 1rem 0; overflow-x: auto; }
.cell:empty { display: none; }
.cell-error, .observablehq--error { color: var(--theme-error, #b91c1c); }
.cell-error { font: 13px/1.5 var(--monospace, monospace); white-space: pre-wrap; }
@media (min-width: 48rem) {
  .with-menu { grid-template-columns: 13rem minmax(0, 1fr); }
  .site nav { position: sticky; top: 1.5rem; align-self: start; max-height: calc(100vh - 3rem); overflow-y: auto; }
}
@media (min-width: 72rem) {
  .with-outline { grid-template-columns: minmax(0, 1fr) 13rem; }
  .with-menu.with-outline { grid-template-columns: 13rem minmax(0, 1fr) 13rem; }
  .site .outline { display: block; }
}
@media print { .site nav { display: none; } }
`;

// the menu is open where there is room for it beside the text
const OPEN_MENU = `const menu = document.querySelector(".menu details"), wide = matchMedia("(min-width: 48rem)");
if (menu) { const set = () => { menu.open = wide.matches; }; set(); wide.addEventListener("change", set); }`;

export interface PageParts {
  /** The page's path in the site. */
  page: string;
  /** The file it is made of, by its path in the project. */
  file?: string;
  title: string;
  site: Site;
  outline?: readonly Heading[];
  /** The text, as HTML. */
  main: string;
  /** The address of the module that runs its cells. */
  script?: string;
}

/** A page of the site. */
export function pageHtml(parts: PageParts, urls: Styles): string {
  const { page, file, title, site, outline = [], main, script } = parts;
  const menu = count(site.menu) > 1;
  const classes = [
    "site",
    ...(menu ? ["with-menu"] : []),
    ...(outline.length ? ["with-outline"] : []),
  ];
  const headings = outline.map(
    ({ id, level, title }) =>
      `<li${level > 2 ? ' class="deeper"' : ""}><a href="#${escapeHtml(encodeURIComponent(id))}">${title}</a></li>`,
  );
  return [
    "<!doctype html>",
    "<html>",
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title === site.title ? title : `${title} | ${site.title}`)}</title>`,
    stylesHtml(page, urls),
    `<style>${STYLES}</style>`,
    "</head>",
    "<body>",
    `<div class="${classes.join(" ")}">`,
    ...(menu
      ? [
          `<nav class="menu">${SEARCH_BOX}<details><summary>${escapeHtml(site.title)}</summary>${menuHtml(site.menu, page)}</details></nav>`,
          `<script>${OPEN_MENU}</script>`,
          `<script type="module" src="${escapeHtml(encodeURI(relativeTo(page, SEARCH_SCRIPT)))}"></script>`,
        ]
      : []),
    `<main${file ? ` data-source-file="${escapeHtml(file)}"` : ""}>\n${main}\n</main>`,
    ...(outline.length ? [`<nav class="outline"><ul>${headings.join("")}</ul></nav>`] : []),
    "</div>",
    ...(script ? [`<script type="module" src="${escapeHtml(script)}"></script>`] : []),
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/** The first page of a site that has none of its own: the list of its notebooks. */
export const indexHtml = (site: Site, urls: Styles): string =>
  pageHtml(
    {
      page: "index.html",
      title: site.title,
      site: { ...site, menu: [] },
      main: `<h1>${escapeHtml(site.title)}</h1>\n<nav>${menuHtml(site.menu, "index.html")}</nav>`,
    },
    urls,
  );
