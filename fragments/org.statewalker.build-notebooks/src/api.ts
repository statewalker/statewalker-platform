// The notebooks builder's public contract (statewalker/statewalker-root#859, the projects ADR's
// decision 11): each notebook of a project, a Markdown file (its fenced js/ts/jsx/tsx/ojs/sql
// blocks are cells) or an Observable Notebook Kit HTML document, becomes a page that imports
// notebook-kit's runtime and runs its cell graph in the browser, by @statewalker/notebook-build's
// stages; other files are copied. Configured by the manifest's entry for it:
// `builders: [{ "id": "org.statewalker.build-notebooks", "cdn": "https://esm.sh/" }]`.

export const ID = "org.statewalker.build-notebooks";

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
