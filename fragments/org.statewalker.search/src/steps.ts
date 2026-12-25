// The search's steps in the build fragment's chain (`Step`): the index of words after the files are
// cut into pieces, then, each while its setting is on, the one of parts of words and the vectors.
// They run as the runtime's own work and write through the server part (./server.ts).

import type { Workspace } from "@statewalker/core.sdk";
import { declare } from "@statewalker/core.sdk/schema";
import {
  PIECES,
  type PiecesRow,
  type StepSpec,
  type StepTarget,
} from "@statewalker/fragment.build/api";
import { ID } from "./api.js";
import { type IndexedBlock, indexed } from "./blocks.js";
import type { ServerPart, Ways } from "./server.js";

export const WORDS_STEP = `${ID}/words`;
export const PARTS_STEP = `${ID}/parts`;
export const MEANING_STEP = `${ID}/meaning`;
/** The collection of the files in the index of words, by path (`WordsRow`). */
export const WORDS_ROWS = `${ID}/words`;
/** A file in the index of words: its number there, another one each time it is put. */
export type WordsRow = { rev: number };

/** The version of what is put into an index of a file's pieces. */
const VERSION = "1";
/** Blocks embedded in one call: another search gets in between. */
const EMBEDDED = 32;

/** The settings each workspace's steps were last made by. */
export const takenWays = new WeakMap<Workspace, string>();

/** What the steps work with: the server part and the settings, as the runtime. */
export interface IndexStoreApi {
  server: ServerPart;
  ways(): Promise<Ways>;
}
/** Internal to the fragment. */
export const IndexStore = declare(ID).adapter<IndexStoreApi>("store");

type TaskContext = Parameters<Awaited<ReturnType<StepSpec["builders"]>>[number]["run"]>[0];
/** The step after the index of words that takes each file there once more. */
const after = (
  { pieces }: StepTarget,
  id: string,
  add: (path: string, rev: number, blocks: IndexedBlock[]) => Promise<void>,
) => [
  {
    id,
    inputs: [WORDS_ROWS],
    outputs: [`${id}-done`],
    async run(ctx: TaskContext) {
      const row = (await ctx.get(WORDS_ROWS, ctx.key)) as WordsRow | undefined;
      if (row) await add(ctx.key, row.rev, indexed((await pieces(ctx.key)) ?? []).blocks);
    },
  },
];

export function searchSteps(ws: Workspace): StepSpec[] {
  const store = () => ws.requireFor(IndexStore, undefined);
  /** The settings the steps are made by, now. */
  const taken = async () => {
    const ways = await store().ways();
    takenWays.set(ws, JSON.stringify(ways));
    return ways;
  };
  return [
    {
      id: WORDS_STEP,
      version: VERSION,
      builders: ({ project, pieces }) => [
        {
          id: WORDS_STEP,
          inputs: [PIECES],
          outputs: [WORDS_ROWS],
          async run(ctx) {
            const row = (await ctx.get(PIECES, ctx.key)) as PiecesRow | undefined;
            if (!row) return;
            const { sections, blocks } = indexed((await pieces(ctx.key)) ?? []);
            const file = { path: ctx.key, hash: `${VERSION}:${row.hash}`, sections };
            const rev = await store().server.put(project.uri, file, blocks);
            ctx.emit(WORDS_ROWS, ctx.key, { rev } satisfies WordsRow);
          },
          dispose: (path) => store().server.remove(project.uri, path),
        },
      ],
    },
    {
      id: PARTS_STEP,
      // turned off and on again while a project's chain was not open, the step looks unchanged there
      version: async () => `${VERSION}:${await store().server.drops()}`,
      builders: async (target) =>
        (await taken()).parts
          ? after(target, PARTS_STEP, (path, rev, blocks) =>
              store().server.cut(target.project.uri, path, rev, blocks),
            )
          : [],
    },
    {
      id: MEANING_STEP,
      // another model makes them all again
      version: async () => `${VERSION}:${await store().server.model()}`,
      // a change waits for no more than two files
      batch: 2,
      builders: async (target) =>
        (await taken()).meaning && (await store().server.model())
          ? after(target, MEANING_STEP, async (path, rev, blocks) => {
              const { server } = store();
              let from = 0;
              do {
                const some = blocks.slice(from, from + EMBEDDED);
                const part = { first: from === 0, last: from + EMBEDDED >= blocks.length };
                if (!(await server.embed(target.project.uri, path, rev, some, part))) return;
                from += EMBEDDED;
              } while (from < blocks.length);
            })
          : [],
    },
  ];
}
