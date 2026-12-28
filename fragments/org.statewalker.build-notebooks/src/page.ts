// A notebook's page, made in the fragment's server part by @statewalker/notebook-build's stages:
// parsed (Notebook Kit's HTML with linkedom as its DOM, so every host builds it), its `npm:`
// imports pinned to the CDN (no module server, no network at build time), its cells transpiled and
// its page rendered. It reads its text alone, and no file.

import type { Problem } from "@statewalker/fragment.build/api";
import {
  collectSpecifiers,
  isNpmSpecifier,
  parseMarkdown,
  parseNotebookHtml,
  renderPage,
  transpileNotebook,
} from "@statewalker/notebook-build";
import { parseHTML } from "linkedom";
import { ID, type PageUrls, type Rendered } from "./api.js";
import { isMarkdown } from "./names.js";

/** A DOM for Notebook Kit's HTML, on every host. */
function dom() {
  const { document, DOMParser } = parseHTML(
    "<!doctype html><html><head></head><body></body></html>",
  );
  return { document, parser: new DOMParser() } as never;
}

/** Where a compile error says it stopped: "(3:7)" or `loc`. */
function problemOf(path: string, e: unknown): Problem {
  const err = e as { message?: string; loc?: { line?: number; column?: number } };
  const message = String(err?.message ?? e);
  const at = /\((\d+):(\d+)\)/.exec(message);
  const line = err?.loc?.line ?? (at ? Number(at[1]) : undefined);
  return {
    builder: ID,
    path,
    ...(line ? { line } : {}),
    severity: "error",
    message: message.replace(/\s*\(\d+:\d+\)\s*$/, ""),
  };
}

/** The page of the notebook `path`, whose source is `text`, and its problems. */
export function pageOf(path: string, text: string, urls: PageUrls): Rendered {
  try {
    const nb = isMarkdown(path) ? parseMarkdown(text) : parseNotebookHtml(text, dom());
    const pins = new Map(
      collectSpecifiers(nb)
        .filter(isNpmSpecifier)
        .map((s) => [s, `${urls.cdn}${s.replace(/^npm:/, "")}`] as const),
    );
    const cells = transpileNotebook(nb, pins);
    // a cell that does not compile shows its error on the page, and is the notebook's
    // problem, at its line in the source (the cell's own line plus the error's)
    const problems = cells.flatMap((cell): Problem[] => {
      const error = (cell as { error?: string }).error;
      if (!error) return [];
      const value = nb.cells.find((c) => c.id === cell.id)?.value ?? "";
      const at = value ? text.indexOf(value) : -1;
      const first = at >= 0 ? text.slice(0, at).split("\n").length : undefined;
      const within = /\((\d+):(\d+)\)/.exec(error);
      const line = first !== undefined ? first + (within ? Number(within[1]) - 1 : 0) : undefined;
      return [
        {
          builder: ID,
          path,
          ...(line ? { line } : {}),
          severity: "error",
          message: error.replace(/\s*\(\d+:\d+\)\s*$/, ""),
        },
      ];
    });
    const page = renderPage(nb, cells, { runtimeUrl: urls.runtime, stylesUrl: urls.styles });
    return { page, problems };
  } catch (e) {
    return { problems: [problemOf(path, e)] };
  }
}
