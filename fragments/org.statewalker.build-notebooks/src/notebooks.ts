// The notebooks' pipeline (statewalker/statewalker-root#859): one map builder over the sources,
// one task per file, each reading only its own file, so an edit rebuilds that notebook alone. A
// notebook (`.md`, or an `.html` Notebook Kit document) goes through @statewalker/notebook-build's
// stages: parsed (Notebook Kit's HTML with linkedom as its DOM, so every host builds it), its
// `npm:` imports pinned to the CDN (no module server, no network at build time), its cells
// transpiled and its page rendered to `<path>.html`. Any other file is copied (a notebook's data
// and attachments). A cell that does not compile is the notebook's problem, at its line (its page shows the error).

import { type BuildTarget, PROBLEMS, type Problem, SOURCES } from "@statewalker/fragment.build/api";
import { concat, reportProblems, writeBytes } from "@statewalker/fragment.build/builder";
import {
  collectSpecifiers,
  isNpmSpecifier,
  parseMarkdown,
  parseNotebookHtml,
  renderPage,
  transpileNotebook,
} from "@statewalker/notebook-build";
import type { BuilderDef } from "@statewalker/webrun-builder";
import { parseHTML } from "linkedom";
import { DEFAULT_CDN, DEFAULT_RUNTIME, DEFAULT_STYLES, ID, type NotebooksConfig } from "./api.js";

const DEF = "notebook";
const OUTPUTS = "pages";

const isMarkdown = (path: string) => /\.(md|markdown)$/i.test(path);

/** Whether an `.html` file is a Notebook Kit document (its root is `<notebook>`). */
const isKit = (path: string, text: string) =>
  /\.html?$/i.test(path) && /<notebook[\s>]/i.test(text);

/** A notebook's page path: its own, with `.html`. */
export const pagePath = (path: string) => path.replace(/\.(md|markdown|html?)$/i, ".html");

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

export function pipeline(target: BuildTarget): BuilderDef[] {
  const config = target.config as NotebooksConfig;
  const cdn = config.cdn ?? DEFAULT_CDN;
  const runtimeUrl = config.runtime ?? DEFAULT_RUNTIME;
  const stylesUrl = config.styles ?? DEFAULT_STYLES;
  return [
    {
      id: DEF,
      inputs: [SOURCES],
      outputs: [OUTPUTS, PROBLEMS],
      async run(ctx) {
        const path = ctx.key;
        await ctx.get(SOURCES, path);
        const chunks: Uint8Array[] = [];
        for await (const c of target.files.read(`/${path}`)) chunks.push(c);
        const bytes = concat(chunks);
        const text = new TextDecoder().decode(bytes);
        if (!isMarkdown(path) && !isKit(path, text)) {
          await writeBytes(target.output, path, bytes);
          ctx.emit(OUTPUTS, path, { out: path });
          return;
        }
        try {
          const nb = isMarkdown(path) ? parseMarkdown(text) : parseNotebookHtml(text, dom());
          const pins = new Map(
            collectSpecifiers(nb)
              .filter(isNpmSpecifier)
              .map((s) => [s, `${cdn}${s.replace(/^npm:/, "")}`] as const),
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
            const line =
              first !== undefined ? first + (within ? Number(within[1]) - 1 : 0) : undefined;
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
          reportProblems(ctx, DEF, problems);
          const out = pagePath(path);
          await writeBytes(target.output, out, renderPage(nb, cells, { runtimeUrl, stylesUrl }));
          ctx.emit(OUTPUTS, path, { out });
        } catch (e) {
          reportProblems(ctx, DEF, [problemOf(path, e)]);
        }
      },
      async dispose(key, outputs) {
        if (!outputs.some((o) => o.collection === OUTPUTS)) return;
        const out = isMarkdown(key) || /\.html?$/i.test(key) ? pagePath(key) : key;
        await target.output.remove(`/${out}`).catch(() => false);
      },
    },
  ];
}
