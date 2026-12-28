// The notebooks' pipeline (statewalker/statewalker-root#859): one map builder over the sources,
// one task per file, each reading only its own file, so an edit rebuilds that notebook alone. A
// notebook (`.md`, or an `.html` Notebook Kit document) becomes a page at `<path>.html`, made by
// the fragment's server part (src/page.ts), which holds the compilers. Any other file is copied (a
// notebook's data and attachments). A cell that does not compile is the notebook's problem, at its
// line (its page shows the error).

import { type BuildTarget, PROBLEMS, SOURCES } from "@statewalker/fragment.build/api";
import { concat, reportProblems, writeBytes } from "@statewalker/fragment.build/builder";
import type { BuilderDef } from "@statewalker/webrun-builder";
import {
  DEFAULT_CDN,
  DEFAULT_RUNTIME,
  DEFAULT_STYLES,
  ID,
  type NotebooksConfig,
  type Render,
} from "./api.js";
import { isMarkdown } from "./names.js";

const DEF = "notebook";
const OUTPUTS = "pages";

/** Whether an `.html` file is a Notebook Kit document (its root is `<notebook>`). */
const isKit = (path: string, text: string) =>
  /\.html?$/i.test(path) && /<notebook[\s>]/i.test(text);

/** A notebook's page path: its own, with `.html`. */
export const pagePath = (path: string) => path.replace(/\.(md|markdown|html?)$/i, ".html");

/** The files whose output is `page` (an `.html`), in the order that decides whose it is: the
 * `.html` itself (a page of its own or a Notebook Kit document), then the notebooks of its name. */
const claimants = (page: string) => {
  const base = page.replace(/\.html$/i, "");
  return [`${base}.html`, `${base}.md`, `${base}.markdown`, `${base}.htm`];
};

/** An output row's key: the file it is written to, then its source (each row has one producer,
 * and `dispose` removes the file each row names). */
const rowKey = (out: string, source: string) => JSON.stringify([out, source]);
const rowOut = (key: string): string => {
  try {
    const parsed = JSON.parse(key);
    if (Array.isArray(parsed) && typeof parsed[0] === "string") return parsed[0];
  } catch {}
  return key;
};

/** The notebooks' builder; `render`: what makes a notebook's page. */
export function pipeline(target: BuildTarget, render: Render): BuilderDef[] {
  const config = target.config as NotebooksConfig;
  /** Whether a file other than `source` writes the page `out` (a `.htm` only when it is a
   * Notebook Kit document: a plain one is copied as itself). */
  const claimedByAnother = async (out: string, source: string) => {
    if (!/\.html$/i.test(out)) return false;
    for (const other of claimants(out)) {
      if (other === source || !(await target.files.exists(`/${other}`))) continue;
      if (!/\.htm$/i.test(other)) return true;
      const chunks: Uint8Array[] = [];
      for await (const c of target.files.read(`/${other}`)) chunks.push(c);
      if (isKit(other, new TextDecoder().decode(concat(chunks)))) return true;
    }
    return false;
  };
  const urls = {
    cdn: config.cdn ?? DEFAULT_CDN,
    runtime: config.runtime ?? DEFAULT_RUNTIME,
    styles: config.styles ?? DEFAULT_STYLES,
  };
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
          ctx.emit(OUTPUTS, rowKey(path, path), { out: path });
          return;
        }
        // a page another file writes (an `.html` of its own, or a notebook before this one) is
        // that file's: this notebook is a problem, and writes nothing
        const out = pagePath(path);
        for (const other of claimants(out)) {
          if (other === path) break;
          if ((await ctx.get(SOURCES, other)) === undefined) continue;
          reportProblems(ctx, DEF, [
            {
              builder: ID,
              path,
              severity: "error",
              message: `Its page ${out} is ${other}'s: rename one of them`,
            },
          ]);
          return;
        }
        const { page, problems } = await render(path, text, urls);
        reportProblems(ctx, DEF, problems);
        if (page === undefined) return;
        await writeBytes(target.output, out, page);
        ctx.emit(OUTPUTS, rowKey(out, path), { out });
      },
      async dispose(key, outputs) {
        // the files this source wrote, as its rows name them (a plain `.htm` is copied as itself,
        // a Notebook Kit `.htm` is rendered to `.html`: only the row knows which)
        // a page that another file claims is that file's now (it may have written it already,
        // as tasks run in key order): it stays
        for (const o of outputs) {
          if (o.collection !== OUTPUTS) continue;
          const out = rowOut(o.key);
          if (await claimedByAnother(out, key)) continue;
          await target.output.remove(`/${out}`).catch(() => false);
        }
      },
    },
  ];
}
