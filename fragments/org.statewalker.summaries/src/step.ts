// The step that puts the summaries into the build fragment's chain, where the search finds them: it
// asks no model, it only looks up what the job (summaries.ts) made of each text.

import type { Workspace } from "@statewalker/core.sdk";
import {
  PIECES,
  type PiecesRow,
  type StepSpec,
  SUMMARIES,
  type SummaryRow,
} from "@statewalker/fragment.build/api";
import { ID, Store } from "./api.js";
import { takes } from "./summaries.js";
import { fileKey } from "./tree.js";

export const STEP = `${ID}/files`;

export function summaryStep(ws: Workspace): StepSpec {
  const store = () => ws.requireFor(Store, undefined);
  return {
    id: STEP,
    // looked up again each time some were made; what depends on them only where they are others
    version: async () => String(await store().rev()),
    builders: async ({ project }) => {
      const choice = new Map(await store().projects()).get(project.uri);
      if (choice === undefined) return [];
      return [
        {
          id: STEP,
          inputs: [PIECES],
          outputs: [SUMMARIES],
          async run(ctx) {
            const row = (await ctx.get(PIECES, ctx.key)) as PiecesRow | undefined;
            // turned off: the step goes on, so that what it gave is taken back
            if (!choice || !row?.pieces || !takes(choice, ctx.key)) return;
            const [kept] = await store().get([fileKey(row.hash)]);
            // a short text is found by itself
            if (kept && !kept.own && !kept.failed)
              ctx.emit(SUMMARIES, ctx.key, {
                text: kept.text,
                topics: kept.topics,
              } satisfies SummaryRow);
          },
        },
      ];
    },
  };
}
