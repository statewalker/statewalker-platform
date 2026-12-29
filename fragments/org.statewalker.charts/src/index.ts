// The charts fragment: a command that answers rows and how to draw them, and the view of its answer,
// the page's own `Chart`. So a chart is shown wherever a command's answer is: by a `view` block in a
// page or a note, in the assistant's answer, among a chat's calls, in a tab. No server part, no
// client half.

import { command, defineFragment, fail, provide, resultView, Views } from "@statewalker/core.sdk";
import { bind, chart, chartData, MAX_SERIES } from "@statewalker/core.sdk/a2ui";
import { addressOf, pathOf } from "@statewalker/system.files/addresses";
import { ReadFile, StatFile } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { DrawChart, ID, MAX_BYTES, MAX_COLUMNS, MAX_DRAWN, MAX_ROWS } from "./api.js";
import { chartsHelp } from "./help.js";
import { type Row, rowsOf, tooLarge } from "./rows.js";

const ROOT = /^resource:\/\/[^/]+/;

/** The address of `file` as a text in `page` names it; undefined when it is no file of a project. */
function fileFrom(file: string, page = file): string | undefined {
  const root = ROOT.exec(ROOT.test(file) ? file : page)?.[0];
  if (!root) return;
  let own = page.slice(root.length + 1);
  try {
    own = decodeURIComponent(own);
  } catch {
    // a name with a bare "%"
  }
  const path = pathOf(file, own, root);
  return path && `${root}/${addressOf(path)}`;
}

export default defineFragment({
  id: ID,
  title: "Charts",
  requires: [L10n, Views],
  contributes: [
    command(DrawChart, async (ctx, { file, rows: given, page, ...how }) => {
      const large = { rows: MAX_ROWS, columns: MAX_COLUMNS, bytes: MAX_BYTES, drawn: MAX_DRAWN };
      let rows = given as Row[] | undefined;
      if (file !== undefined) {
        const uri = fileFrom(file, page);
        if (!uri) return fail(DrawChart, "bad-address", { file });
        // both read it as the caller
        const at = await ctx.runtime.run(StatFile, { uri });
        if (!at.exists) return fail(DrawChart, "not-found", { file });
        if (at.kind !== "file") return fail(DrawChart, "not-rows", { file });
        if ((at.size ?? 0) > MAX_BYTES) return fail(DrawChart, "too-large", large);
        const { base64 = "" } = await ctx.runtime.run(ReadFile, { uri, encoding: "base64" });
        const read = rowsOf(
          uri,
          Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
        );
        if (!read) return fail(DrawChart, "not-rows", { file });
        if (read === "too-large") return fail(DrawChart, read, large);
        rows = read;
      }
      if (!rows) return fail(DrawChart, "nothing-given", {});
      if (tooLarge(rows)) return fail(DrawChart, "too-large", large);
      const read = chartData({ ...how, rows });
      if ("problem" in read) {
        const { problem, column = "" } = read;
        if (problem === "no-column") {
          const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))].join(", ");
          return fail(DrawChart, problem, { column, columns });
        }
        if (problem === "too-many-series") return fail(DrawChart, problem, { most: MAX_SERIES });
        return fail(DrawChart, "no-numbers", { column });
      }
      // only what is drawn: the other columns stay in the file
      const { x, columns } = read;
      const kept = [x, ...(how.by ? [how.by] : []), ...columns];
      const answer = {
        ...how,
        x,
        rows: rows.map((row) => Object.fromEntries(kept.map((c) => [c, row[c]]))),
      };
      if (JSON.stringify(answer).length > MAX_DRAWN) return fail(DrawChart, "too-large", large);
      return answer;
    }),
    resultView(DrawChart, {
      icon: "chart-column",
      data: [],
      load(object, _ctx, { result }) {
        if (result.title) object.data.title = result.title;
      },
      components: () => [chart("root", bind("/result"))],
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => chartsHelp }) }),
  ],
});
