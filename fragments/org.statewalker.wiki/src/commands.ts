// The wiki's commands: for agents and MCP (wikis, search), the views and the JSON API.

import { command, fail, Views, via } from "@statewalker/core.sdk";
import { confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import {
  type Answer,
  Ask,
  DeleteSnapshot,
  GetSnapshot,
  ListSnapshots,
  ListWikis,
  Reindex,
  RestoreSnapshot,
  RunReport,
  SaveAnswer,
  SearchWiki,
  ShowWiki,
  WIKI_TYPE,
  WikiStore,
  wikiView,
} from "./api.js";
import { ask } from "./ask.js";
import { find, whose, wikisFor } from "./find.js";
import { linkOf } from "./index-core.js";
import { refresh, statsOf } from "./indexer.js";
import { tellStep } from "./steps.js";

/** The default and the largest number of sections a search answers. */
const LIMIT = 10;
const MAX_LIMIT = 50;

export const commands = () => [
  command(ListWikis, async (ctx) => ({ wikis: await statsOf(ctx, await wikisFor(ctx)) })),
  command(SearchWiki, async (ctx, { query, wiki, limit, size }) => {
    const n = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(limit) || LIMIT)));
    const found = (await find(ctx, String(query ?? ""), wiki, n, size)).map(
      ({ by: _by, ...s }) => ({
        ...s,
        cite: linkOf(s),
      }),
    );
    if (size !== undefined) return { results: found };
    return { results: found.map(({ text: _text, ...result }) => result) };
  }),
  command(Reindex, async (ctx, { wiki, force }) => {
    const reports = [];
    for (const w of await wikisFor(ctx, wiki)) reports.push(await refresh(ctx, w, !!force));
    return { wikis: reports };
  }),
  command(Ask, async (ctx, { question, wiki, collection, steps }) =>
    ask(ctx, String(question ?? ""), { wiki, collection }, (step) => {
      if (steps) tellStep(ctx.workspace, whose(ctx), steps, step);
    }),
  ),
  command(SaveAnswer, async (ctx, { answer }) => {
    const a = answer as Partial<Answer> | undefined;
    if (
      typeof a?.question !== "string" ||
      typeof a.text !== "string" ||
      !Array.isArray(a.citations)
    )
      fail(SaveAnswer, "not-an-answer", {});
    return ctx.get(WikiStore).saveSnapshot(whose(ctx), "answer", a.question, [a as Answer]);
  }),
  command(RunReport, async (ctx, { title, questions, wiki }) => {
    const asked = (Array.isArray(questions) ? questions : [])
      .map((q) => String(q).trim())
      .filter(Boolean);
    if (!asked.length) fail(RunReport, "no-questions", {});
    const answers: Answer[] = [];
    for (const q of asked) answers.push(await ask(ctx, q, { wiki }));
    const name = String(title ?? "").trim() || asked[0] || "";
    return ctx.get(WikiStore).saveSnapshot(whose(ctx), "report", name, answers);
  }),
  command(ListSnapshots, async (ctx) => ({
    snapshots: await ctx.get(WikiStore).snapshots(whose(ctx)),
  })),
  // a pure forward: the server part answers "no-snapshot" as data, `via` fails with it
  command(GetSnapshot, via(WikiStore, "snapshot"), {
    args: ({ id }, ctx) => [whose(ctx), String(id)],
  }),
  command(DeleteSnapshot, async (ctx, { id, confirm = true }) => {
    const known = (await ctx.get(WikiStore).snapshots(whose(ctx))).find((s) => s.id === id);
    if (!known) return fail(DeleteSnapshot, "no-snapshot", { id });
    if (
      confirm &&
      !(await confirmed(ctx, {
        title: await ctx.t("viewer.delete.title", "Delete the saved answer “{title}”?", {
          title: known.title,
        }),
        undo: true,
        yes: await ctx.t("viewer.delete.yes", "Delete Answer"),
      }))
    )
      return { cancelled: true as const };
    const title = await ctx.get(WikiStore).deleteSnapshot(whose(ctx), id);
    if (title === null) return fail(DeleteSnapshot, "no-snapshot", { id });
    await offerUndo(
      ctx,
      await ctx.t("viewer.deleted", "Saved answer deleted: {title}", { title }),
      RestoreSnapshot,
      { id },
    );
    return { ok: true as const };
  }),
  command(RestoreSnapshot, async (ctx, { id }) =>
    (await ctx.get(WikiStore).restoreSnapshot(whose(ctx), id))
      ? { ok: true as const }
      : fail(RestoreSnapshot, "no-snapshot", { id }),
  ),
  command(
    ShowWiki,
    async (ctx, { snapshot: wanted }) => {
      const snapshot = wanted && (await ctx.runtime.run(GetSnapshot, { id: wanted }));
      // the wikis as the caller sees them: a view loads as the runtime, which sees every one
      const { wikis } = await ctx.runtime.run(ListWikis, {});
      const user = whose(ctx);
      const id = wikiView(user);
      const surfaceId = await ctx.get(Views).open({ id, type: WIKI_TYPE, params: { user, wikis } });
      if (snapshot) await ctx.get(Views).update(surfaceId, { snapshot, source: null });
      return { surfaceId };
    },
    { menu: { menu: "view", order: 2, icon: "book-open" } },
  ),
];
