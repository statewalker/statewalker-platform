// The runtime half of the SQL pages: the view of a `.sql` file as a page, whose queries run in the
// browser's page, and `read`, which answers what it shows with no page open, for agents. Both ask
// org.statewalker.sql-tables, as whoever asks. It has no server part: there is nothing to keep.

import { command, defineFragment, fail, nameOf, provide, Views } from "@statewalker/core.sdk";
import { QuerySql } from "@statewalker/fragment.sql-tables/api";
import { mayRead } from "@statewalker/fragment.sql-tables/sources";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { ID, MAX_ROWS, ReadPage, ROWS, SECONDS, SQL_PAGE } from "./api.js";
import { pagesHelp } from "./help.js";
import { QueryFailed, runPage } from "./page.js";
import { sayer } from "./texts.js";
import { isPage, labelsIn, openPage, pageAction, pageView } from "./view.js";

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
      const until = Date.now() + SECONDS * 1000;
      const query = ctx.command(QuerySql);
      const content = await runPage(text, {
        say: sayer(await labelsIn(ctx)),
        rows,
        ...(choices && { chosen: choices }),
        async ask(sql, params) {
          const left = Math.ceil((until - Date.now()) / 1000);
          const answer = await query.settle({
            files: [file],
            sql,
            params,
            rows: MAX_ROWS,
            // the last ones end at once when the page took its time
            seconds: Math.max(1, Math.min(EACH, left)),
          });
          if ("value" in answer) return answer.value;
          const { code, message } = answer.error;
          if (IN_PLACE.includes(code)) throw new QueryFailed(message);
          if (code === "no-engine") return fail(ReadPage, "no-engine", {});
          return fail(ReadPage, "unreadable", { reason: message });
        },
      });
      // an agent is told that it chose what there is not, rather than shown something else
      for (const [wanted, value] of Object.entries(choices ?? {})) {
        const at = content.find(
          (b) => b.type === "choice" && b.name.toLowerCase() === wanted.toLowerCase(),
        );
        if (at?.type !== "choice" || String(at.value) !== String(value))
          return fail(ReadPage, "not-a-choice", { name: wanted });
      }
      return { title: name.replace(/\.sql$/i, ""), content };
    }),
    openPage,
    pageView,
    pageAction,
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => pagesHelp }) }),
  ],
  client: { source: "../client/client.tsx", components: [SQL_PAGE] },
});
