// The extractions fragment (statewalker/statewalker-root#1266): tables filled from files by a model. A
// definition (`*.extraction.json`) names the files and describes the fields; a job (workflow.ts, its
// steps in fill.ts) asks the model what it was not asked yet on each text (extract.ts), the server
// part keeps the answers, and the tables are written as Parquet files beside the definition.

import { adapter, defineFragment, provide, Views } from "@statewalker/core.sdk";
import { AgentPlugin } from "@statewalker/fragment.assistant/api";
import { ProblemSource, Products } from "@statewalker/fragment.build/api";
import { RowsFromFiles } from "@statewalker/fragment.scripts/api";
import { Model } from "@statewalker/system.agents/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { GRID_PANEL, ID, Store, type StoreApi } from "./api.js";
import { commands } from "./commands.js";
import { steps } from "./fill.js";
import { follow, problemsOf } from "./follow.js";
import { gridCommands } from "./grid.js";
import { SKILL } from "./guide.js";
import { extractionsHelp } from "./help.js";
import { making } from "./new.js";
import { rowsFromFiles } from "./rows.js";
import type { server } from "./server.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Extractions",
  client: { source: "../client/client.tsx", components: [GRID_PANEL] },
  requires: [L10n, Model, Products, Views, Workbench],
  steps,
  start: ({ workspace }) => follow({ workspace }),
  contributes: [
    // the runtime's own record: what is told of it was checked before (commands.ts, fill.ts). A job is
    // its caller's
    adapter<StoreApi, typeof server>(Store, (f) => {
      const { server } = f.asRuntime();
      return {
        missing: (texts, units) => server.missing(texts, units),
        get: (texts, units) => server.get(texts, units),
        put: (text, kept) => server.put(text, kept),
        words: (stored) => server.words(stored),
        keepWords: (known) => server.keepWords(known),
        scores: (texts, searches) => server.scores(texts, searches),
        score: (tested) => server.score(tested),
        use: (definition, texts, units) => server.use(definition, texts, units),
        stood: (definition) => server.stood(definition),
        stand: (definition, texts) => server.stand(definition, texts),
        home: () => server.home(),
        used: () => server.used(),
        drop: (definitions) => server.drop(definitions),
        forgetFailed: (texts, units) => server.forgetFailed(texts, units),
        followed: () => server.followed(),
        note: (definition, more) => server.note(definition, more),
        spend: (definition, month, tokens) => server.spend(definition, month, tokens),
        start: (title, params) => f.server.start(title, params),
      };
    }),
    ...commands(),
    ...gridCommands(),
    ...making(),
    ...views(),
    provide(RowsFromFiles, {
      level: "workspace",
      create: (workspace) => rowsFromFiles({ workspace }),
    }),
    provide(AgentPlugin, {
      level: "workspace",
      create: () => ({ name: "extract", skills: [SKILL] }),
    }),
    provide(ProblemSource, {
      level: "workspace",
      create: (workspace) => ({ problems: (uri) => problemsOf({ workspace }, uri) }),
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => extractionsHelp }) }),
  ],
});
