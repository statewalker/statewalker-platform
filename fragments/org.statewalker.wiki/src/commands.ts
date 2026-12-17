// The wiki's commands: for agents and MCP (wikis, search), the views and the JSON API.

import { command, menu, Views } from "@statewalker/core.kernel";
import type { Answer } from "./api.js";
import {
  Ask,
  DeleteSnapshot,
  GetSnapshot,
  ListSnapshots,
  ListWikis,
  Reindex,
  RunReport,
  SaveAnswer,
  SearchWiki,
  ShowWiki,
  WIKI_TYPE,
  wikiView,
} from "./api.js";
import { ask } from "./ask.js";
import { find, textsOf, whose, wikisFor } from "./find.js";
import { refresh } from "./indexer.js";
import type { Link } from "./server.js";

/** The default and the largest number of sections a search answers. */
const LIMIT = 10;
const MAX_LIMIT = 50;

export const commands = (f: Link) => [
  command(
    ListWikis,
    async (scope) => {
      const wikis = await wikisFor(f, scope);
      const stats = await f.for(scope.caller).server.stats(wikis.map((w) => w.id));
      return {
        wikis: wikis.map((w, i) => {
          const s = stats[i];
          return {
            id: w.id,
            uri: w.uri,
            title: w.title,
            documents: s?.documents ?? 0,
            sections: s?.sections ?? 0,
            ...(s?.indexed ? { indexed: s.indexed } : {}),
          };
        }),
      };
    },
    "Wikis",
  ),
  command(
    SearchWiki,
    async (scope, { query, wiki, limit }) => {
      const n = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(limit) || LIMIT)));
      const found = await find(f, scope, String(query ?? ""), wiki, n);
      return { results: found.map(({ text: _text, ...result }) => result) };
    },
    "Search the Wikis",
  ),
  command(
    Reindex,
    async (scope, { wiki, force }) => {
      const reports = [];
      for (const w of await wikisFor(f, scope, wiki)) reports.push(await refresh(f, w, !!force));
      return { wikis: reports };
    },
    "Index the Wikis",
  ),
  command(
    Ask,
    async (scope, { question, wiki }) => ask(f, scope, String(question ?? ""), wiki),
    "Ask the Wikis",
  ),
  command(
    SaveAnswer,
    async (scope, { answer }) => {
      const a = answer as Partial<Answer> | undefined;
      if (
        typeof a?.question !== "string" ||
        typeof a.text !== "string" ||
        !Array.isArray(a.citations)
      ) {
        const t = await textsOf(scope.workspace);
        throw new Error(t("error.answer", "Not an answer"));
      }
      return f.server.saveSnapshot(whose(scope), "answer", a.question, [a as Answer], Date.now());
    },
    "Save the Answer",
  ),
  command(
    RunReport,
    async (scope, { title, questions, wiki }) => {
      const t = await textsOf(scope.workspace);
      const asked = (Array.isArray(questions) ? questions : [])
        .map((q) => String(q).trim())
        .filter(Boolean);
      if (!asked.length) throw new Error(t("error.questions", "A report needs a question"));
      const answers: Answer[] = [];
      for (const q of asked) answers.push(await ask(f, scope, q, wiki));
      const name = String(title ?? "").trim() || asked[0] || "";
      return f.server.saveSnapshot(whose(scope), "report", name, answers, Date.now());
    },
    "Run a Report",
  ),
  command(
    ListSnapshots,
    async (scope) => ({ snapshots: await f.server.snapshots(whose(scope)) }),
    "Answers and Reports",
  ),
  command(GetSnapshot, async (scope, { id }) =>
    f.for(scope.caller).server.snapshot(whose(scope), String(id)),
  ),
  command(
    DeleteSnapshot,
    async (scope, { id }) => {
      await f.server.deleteSnapshot(whose(scope), String(id));
      return { ok: true as const };
    },
    "Delete",
  ),
  command(
    ShowWiki,
    async (scope) => {
      // the wikis as the caller sees them: a view loads as the runtime, which sees every one
      const { wikis } = await scope.runtime.run(ListWikis, {});
      const user = whose(scope);
      const views = scope.workspace.require(Views);
      const id = wikiView(user);
      const open = (await views.list()).includes(id);
      const surfaceId = await views.open({ id, type: WIKI_TYPE, params: { user, wikis } });
      if (open) await views.reload(id);
      return { surfaceId };
    },
    "Wiki",
  ),
];

export const menus = () => [
  menu(ShowWiki, { menu: "view", title: "Wiki", group: "5", icon: "library" }),
];
