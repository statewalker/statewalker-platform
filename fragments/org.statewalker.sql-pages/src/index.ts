// The runtime half of the SQL pages: the view of a `.sql` file as a page, whose queries run in the
// browser's page, and `read`, which answers what it shows with no page open, for agents. Both ask
// org.statewalker.sql-tables, as whoever asks. It has no server part: there is nothing to keep.

import {
  command,
  defineFragment,
  fail,
  nameOf,
  Projects,
  provide,
  Views,
} from "@statewalker/core.sdk";
import { QuerySql } from "@statewalker/fragment.sql-tables/api";
import { mayRead } from "@statewalker/fragment.sql-tables/sources";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { ID, MAX_ROWS, ReadPage, ROWS, SECONDS, SQL_PAGE } from "./api.js";
import { pagesHelp } from "./help.js";
import { QueryFailed, runPage, timed } from "./page.js";
import { sayer } from "./texts.js";
import { isPage, labelsIn, openPage, pageAction, pagesFollow, pageView } from "./view.js";

/** What a query fails with in its place, beside the rest of the page. */
const IN_PLACE = ["sql", "no-time", "no-memory"];
/** The longest one query runs, in seconds. */
const EACH = 20;

export default defineFragment({
  id: ID,
  title: "SQL Pages",
  requires: [L10n, Views],
  contributes: [
    command(ReadPage, async (ctx, { file, choices, rows = ROWS }) => {
      const name = nameOf(file);
      if (!isPage(file)) return fail(ReadPage, "not-a-page", { file: name });
      const text =
        mayRead(ctx)(file) && (await ctx.workspace.resource(file).require(FileContent).text());
      if (typeof text !== "string") return fail(ReadPage, "not-found", { file: name });
      const say = sayer(await labelsIn(ctx));
      const project = await ctx.get(Projects).of(file);
      const query = ctx.command(QuerySql);
      const content = await runPage(text, {
        say,
        rows,
        ...(project && { at: { uri: file, project: project.uri } }),
        ...(choices && { chosen: choices }),
        ask: timed(
          async (sql, params, seconds) => {
            const answer = await query.settle({
              files: [file],
              sql,
              params,
              rows: MAX_ROWS,
              seconds,
            });
            if ("value" in answer) return answer.value;
            const { code, message } = answer.error;
            if (IN_PLACE.includes(code)) throw new QueryFailed(message);
            if (code === "no-engine") return fail(ReadPage, "no-engine", {});
            return fail(ReadPage, "unreadable", { reason: message });
          },
          { each: EACH, total: SECONDS, say },
        ),
      });
      // an agent is told that it chose what there is not, rather than shown something else
      for (const [wanted, value] of Object.entries(choices ?? {})) {
        const at = content.find(
          (b) => "value" in b && b.name.toLowerCase() === wanted.toLowerCase(),
        );
        if (!at || !("value" in at) || String(at.value) !== String(value))
          return fail(ReadPage, "not-a-choice", { name: wanted });
      }
      return { title: name.replace(/\.sql$/i, ""), content };
    }),
    openPage,
    pageView,
    pageAction,
    pagesFollow,
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => pagesHelp }) }),
  ],
  client: { source: "../client/client.tsx", components: [SQL_PAGE] },
});
