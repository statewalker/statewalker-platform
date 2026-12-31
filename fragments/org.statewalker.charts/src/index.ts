// The charts fragment: a command that answers rows and how to draw them, and the view of its answer,
// the page's own `Chart`. So a chart is shown wherever a command's answer is: by a `view` block in a
// page or a note, in the assistant's answer, among a chat's calls, in a tab. And a view where one is
// made of a table and put into a page (make.ts). No server part, no client half.

import { command, defineFragment, fail, provide, resultView, Views } from "@statewalker/core.sdk";
import { bind, chart, chartData, MAX_SERIES } from "@statewalker/core.sdk/a2ui";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { DrawChart, ID, MAX_DRAWN } from "./api.js";
import { chartsHelp } from "./help.js";
import { fileActions, makeChart, makeType } from "./make.js";
import { LARGE, rowsAt } from "./read.js";
import { type Row, tooLarge } from "./rows.js";

export default defineFragment({
  id: ID,
  title: "Charts",
  requires: [L10n, Views],
  contributes: [
    command(DrawChart, async (ctx, { file, rows: given, page, ...how }) => {
      const rows =
        file === undefined ? (given as Row[] | undefined) : await rowsAt(ctx, file, page);
      if (!rows) return fail(DrawChart, "nothing-given", {});
      if (tooLarge(rows)) return fail(DrawChart, "too-large", LARGE);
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
      if (JSON.stringify(answer).length > MAX_DRAWN) return fail(DrawChart, "too-large", LARGE);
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
    makeChart,
    makeType,
    fileActions(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => chartsHelp }) }),
  ],
});
