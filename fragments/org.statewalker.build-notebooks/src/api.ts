// The notebooks builder's public contract (statewalker/statewalker-root#859, the projects ADR's
// decision 11): each notebook of a project, a Markdown file (its fenced js/ts/jsx/tsx/ojs/sql
// blocks are cells) or an Observable Notebook Kit HTML document, becomes a page that imports
// notebook-kit's runtime and runs its cell graph in the browser, by @statewalker/notebook-build's
// stages; other files are copied. Configured by the manifest's entry for it:
// `builders: [{ "id": "org.statewalker.build-notebooks", "cdn": "https://esm.sh/" }]`.

import { declare } from "@statewalker/core.sdk";
import type { Problem } from "@statewalker/fragment.build/api";
import type { FilesApi } from "@statewalker/webrun-files";

export const ID = "org.statewalker.build-notebooks";
const { adapter } = declare(ID);

/** What a page imports and links. */
export interface PageUrls {
  /** Where an `npm:` import goes. */
  cdn: string;
  /** notebook-kit's runtime module. */
  runtime: string;
  styles: string;
}

/** A notebook's page, none when the notebook can't be read, and its problems. */
export interface Rendered {
  page?: string;
  problems: Problem[];
}

/** Makes the page of the notebook `path`, whose source is `text`. */
export type Render = (path: string, text: string, urls: PageUrls) => Promise<Rendered>;

/** The fragment's own gateway to its server part (ADR fragment-declaration-api), reached as the
 * runtime (a build is the runtime's own work): the storage its builder's engines keep their state
 * in, its instance's, and what makes a page. */
export interface NotebooksServerApi {
  storage: FilesApi;
  page: Render;
}
export const State = adapter<NotebooksServerApi>("state");

export interface NotebooksConfig {
  /** Where an `npm:` import goes (`npm:d3` → `<cdn>d3`; default `https://esm.sh/`). */
  cdn?: string;
  /** notebook-kit's runtime module, which every page imports (default: its build on the CDN). */
  runtime?: string;
  /** A stylesheet every page links (default: notebook-kit's own on the CDN). */
  styles?: string;
}

export const DEFAULT_CDN = "https://esm.sh/";
export const NOTEBOOK_KIT = "@observablehq/notebook-kit@2.12.0";
export const DEFAULT_RUNTIME = `${DEFAULT_CDN}${NOTEBOOK_KIT}/runtime`;
export const DEFAULT_STYLES = `${DEFAULT_CDN}${NOTEBOOK_KIT}/index.css`;
