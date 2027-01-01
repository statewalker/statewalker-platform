// The notebooks builder's public contract (statewalker/statewalker-root#859, the projects ADR's
// decision 11; statewalker/statewalker-root#1159): the notebooks of a project, Markdown files (their
// fenced js/ts/jsx/tsx/ojs/sql blocks are cells) or Observable Notebook Kit HTML documents, become
// a site: pages with a menu, which import notebook-kit's runtime and run their cells in the browser,
// and the modules those cells import. Data is copied. Configured by the manifest's entry for it:
// `builders: [{ "id": "org.statewalker.build-notebooks", "cdn": "https://esm.sh/" }]`.

import { declare } from "@statewalker/core.sdk/schema";
import type { Problem } from "@statewalker/fragment.build/api";
import type { SiteTable } from "@statewalker/fragment.sql-tables/api";
import type { FilesApi } from "@statewalker/webrun-files";
import type { FetchedPackage } from "./packages.js";
import type { Site } from "./site.js";
import type { Mapped } from "./source-map.js";

export const ID = "org.statewalker.build-notebooks";
const { adapter } = declare(ID);

/** Where packages come from. */
export interface Cdn {
  /** Where an `npm:` import goes. */
  cdn: string;
  /** The server whose files the site has itself; none: pages read them there. */
  origin?: string;
}

/** What a page imports and links. */
export interface PageUrls extends Cdn {
  /** notebook-kit's runtime module. */
  runtime: string;
  /** The one stylesheet pages link, in place of notebook-kit's. */
  styles?: string;
  /** How the names of files end that the site has as pictures too, each in `picturePath`. */
  pictured?: readonly string[];
}

/** What a page or a module needs of the CDN: files by their addresses, and names of notebook-kit's
 * library (`libraryOf`). */
export type Needs = {
  urls: string[];
  library: string[];
};

/** The tables that a page's queries ask: a database of the project, or a folder's data files. */
export type PageDatabase = {
  /** What the build knows it by. */
  key: string;
  /** Its files by their paths in the site, with their tables; `left`: why the site has not one. */
  files: { path: string; name: string; tables?: SiteTable[]; left?: "outside" | "excluded" }[];
  /** Why it has none. */
  problem?: string;
};
/** What a page asks in SQL with: the site's module for it, and the databases by what a cell says
 * ("" is its folder's). */
export type PageSql = { code: string; databases: Record<string, PageDatabase> };
/** A query asked when the site is built, and the file of the site that has its answer. */
export type SavedQuery = {
  out: string;
  query: string;
  /** Its database's `key`. */
  key: string;
  line?: number;
};

/** A part of a page: its text up to the next heading. */
export type Section = {
  /** Its heading's; none before the first. */
  id?: string;
  title?: string;
  text: string;
};

/** A notebook's page, none when the notebook can't be read, the project's files it imports (as it
 * names them), and its problems. */
export interface Rendered {
  page?: string;
  needs?: Needs;
  /** What its text says, by its sections: what a search finds. */
  sections?: Section[];
  /** The module that runs its cells (`scriptPath`) and its source map; none without cells. */
  script?: Mapped;
  imports: string[];
  /** What it asks in SQL: whether as it runs, and what is asked when the site is built. */
  asks?: { live: boolean; saved: SavedQuery[] };
  problems: Problem[];
}

/** Makes the page of the notebook `path`, whose source is `text`, in `site`. */
export type Render = (
  path: string,
  text: string,
  urls: PageUrls,
  site: Site,
  sql?: PageSql,
) => Promise<Rendered>;

/** A module as a browser loads it, none when it does not compile, and the project's files it
 * imports. */
export interface Module {
  code?: string;
  /** Its source map. */
  map?: string;
  imports: string[];
  needs?: Needs;
  problem?: Problem;
}
export type Compile = (path: string, source: string, cdn: Cdn) => Promise<Module>;
/** Fetches a file of the CDN at `origin`. */
export type Fetch = (url: string, origin: string) => Promise<FetchedPackage>;

/** The fragment's own gateway to its server part (ADR fragment-declaration-api), reached as the
 * runtime (a build is the runtime's own work): the storage its builder's engines keep their state
 * in, its instance's, and what makes a page and a module. */
export interface NotebooksServerApi {
  storage: FilesApi;
  page: Render;
  module: Compile;
  fetched: Fetch;
}
export const State = adapter<NotebooksServerApi>("state");

export interface NotebooksConfig {
  /** Where an `npm:` import goes (`npm:d3` → `<cdn>d3`; default `https://esm.sh/`). */
  cdn?: string;
  /** "cdn": pages read their packages on the CDN; by default the site has them itself, fetched as
   * it is built. */
  packages?: "site" | "cdn";
  /** notebook-kit's runtime module, which every page imports (default: its build on the CDN). */
  runtime?: string;
  /** A stylesheet every page links, in place of notebook-kit's own on the CDN. */
  styles?: string;
  /** The site's title (default: the project's name). */
  title?: string;
  /** The site's menu (default: its notebooks by their folders). */
  pages?: SiteEntry[];
  /** The files that never go to the site, as `.gitignore` names them. */
  exclude?: string[];
}

/** An entry of the menu: a notebook by its path, with another name for it, or a named group. */
export type SiteEntry = string | { name?: string; path?: string; pages?: SiteEntry[] };

export const DEFAULT_CDN = "https://esm.sh/";
export const NOTEBOOK_KIT = "@observablehq/notebook-kit@2.12.0";
export const DEFAULT_RUNTIME = `${DEFAULT_CDN}${NOTEBOOK_KIT}/runtime`;
