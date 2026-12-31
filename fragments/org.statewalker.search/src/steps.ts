// The search's steps in the build fragment's chain (`Step`): the index of words after the files are
// cut into pieces, then, each while its setting is on, the one of parts of words and the vectors.
// They run as the runtime's own work and write through the server part (./server.ts).

import { Projects, plainUri, type Workspace } from "@statewalker/core.sdk";
import { declare } from "@statewalker/core.sdk/schema";
import {
  PIECES,
  type PiecesRow,
  type StepSpec,
  type StepTarget,
  SUMMARIES,
  type SummaryRow,
} from "@statewalker/fragment.build/api";
import { ID } from "./api.js";
import { type IndexedBlock, indexed } from "./blocks.js";
import { type Choice, choiceOf, takes } from "./choice.js";
import type { Dropped, ServerPart, Ways } from "./server.js";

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

/** The choice each project's steps were last made by, in a workspace. */
const taken = new WeakMap<Workspace, Map<string, string>>();
/** The choice that the steps of the project at `uri` were last made by, if they were. */
export const takenChoice = (ws: Workspace, uri: string) => taken.get(ws)?.get(uri);

/** What the steps work with: the server part and the settings, as the runtime. */
export interface IndexStoreApi {
  server: ServerPart;
  ways(): Promise<Ways>;
}
/** Internal to the fragment. */
export const IndexStore = declare(ID).adapter<IndexStoreApi>("store");

/** The choice for a project: what its settings say or, while its manifest can't be read, what they
 * said before. */
export async function choiceFor(
  { project, settings, damaged }: { project: string; settings: object; damaged?: boolean },
  { server, ways }: { server: ServerPart; ways: Ways },
): Promise<Choice> {
  const kept = damaged ? await server.choice(project) : undefined;
  return kept ? (JSON.parse(kept) as Choice) : choiceOf({ ...settings }, ways);
}

type BuilderDef = Awaited<ReturnType<StepSpec["builders"]>>[number];
type TaskContext = Parameters<BuilderDef["run"]>[0];
const summaryOf = async (ctx: TaskContext) =>
  (await ctx.get(SUMMARIES, ctx.key)) as SummaryRow | undefined;
/** The step after the index of words that takes each file there once more. */
const after = (
  { pieces }: StepTarget,
  id: string,
  add: (path: string, rev: number, blocks: IndexedBlock[]) => Promise<void>,
) => [
  {
    id,
    inputs: [WORDS_ROWS, SUMMARIES],
    outputs: [`${id}-done`],
    async run(ctx: TaskContext) {
      const row = (await ctx.get(WORDS_ROWS, ctx.key)) as WordsRow | undefined;
      if (row) {
        const { blocks } = indexed((await pieces(ctx.key)) ?? [], await summaryOf(ctx));
        await add(ctx.key, row.rev, blocks);
      }
    },
  },
];

export function searchSteps(ws: Workspace): StepSpec[] {
  const store = () => ws.requireFor(IndexStore, undefined);
  /** The choice for a project, now. */
  const chosen = async (uri: string): Promise<Choice> => {
    const project = ws.registry.has(Projects.id)
      ? (await ws.require(Projects).list()).find((p) => plainUri(p.uri.replace(/\/+$/, "")) === uri)
      : undefined;
    const { settings = {}, damaged } = project ?? {};
    const { server, ways } = store();
    return choiceFor({ project: uri, settings, damaged }, { server, ways: await ways() });
  };
  /** The same, as what the project's steps are made by, and how often its indexes were dropped
   * until then: read first, so that a drop in between is one more. */
  const take = async ({ project }: StepTarget) => {
    const drops = await store().server.drops(project.uri);
    const choice = await chosen(project.uri);
    if (!taken.has(ws)) taken.set(ws, new Map());
    taken.get(ws)?.set(project.uri, JSON.stringify(choice));
    return { ...choice, drops };
  };
  /** Dropped and turned on again while a project's chain was not open, a step looks unchanged
   * there: its version tells how often that was. */
  const again = async (project: string, which: Dropped) => {
    const times = (await store().server.drops(project))[which];
    return times ? `:${times}` : "";
  };
  return [
    {
      id: WORDS_STEP,
      // other files to take: each is looked at again
      version: async ({ uri }) => {
        const { extensions, exclude } = await chosen(uri);
        const files = extensions || exclude ? `:${JSON.stringify([extensions, exclude])}` : "";
        return `${VERSION}${await again(uri, "all")}${files}`;
      },
      builders: async (target) => {
        const { project, pieces } = target;
        const choice = await take(target);
        if (!choice.on) return [];
        const words: BuilderDef = {
          id: WORDS_STEP,
          inputs: [PIECES, SUMMARIES],
          outputs: [WORDS_ROWS],
          async run(ctx) {
            if (!takes(choice, ctx.key)) return store().server.remove(project.uri, ctx.key);
            const row = (await ctx.get(PIECES, ctx.key)) as PiecesRow | undefined;
            if (!row) return;
            const summary = await summaryOf(ctx);
            const { sections, blocks } = indexed((await pieces(ctx.key)) ?? [], summary);
            const hash = `${VERSION}:${row.hash}${summary ? `:${JSON.stringify(summary)}` : ""}`;
            const file = { path: ctx.key, hash, sections };
            const { all } = choice.drops;
            const rev = await store().server.put(project.uri, file, blocks, all);
            if (rev !== undefined) ctx.emit(WORDS_ROWS, ctx.key, { rev } satisfies WordsRow);
          },
          dispose: (path) => store().server.remove(project.uri, path),
        };
        return [words];
      },
    },
    {
      id: PARTS_STEP,
      version: async ({ uri }) => `${VERSION}:${(await store().server.drops(uri)).grams}`,
      builders: async (target) => {
        const { on, parts, drops } = await take(target);
        return on && parts
          ? after(target, PARTS_STEP, (path, rev, blocks) =>
              store().server.cut(target.project.uri, path, rev, blocks, drops.grams),
            )
          : [];
      },
    },
    {
      id: MEANING_STEP,
      // another model makes them all again
      version: async ({ uri }) =>
        `${VERSION}:${await store().server.model()}${await again(uri, "vectors")}`,
      // a change waits for no more than two files
      batch: 2,
      builders: async (target) => {
        const { on, meaning, drops } = await take(target);
        return on && meaning && (await store().server.model())
          ? after(target, MEANING_STEP, async (path, rev, blocks) => {
              const { server } = store();
              let from = 0;
              do {
                const some = blocks.slice(from, from + EMBEDDED);
                const part = { first: from === 0, last: from + EMBEDDED >= blocks.length };
                const { uri } = target.project;
                if (!(await server.embed(uri, path, rev, some, part, drops.vectors))) return;
                from += EMBEDDED;
              } while (from < blocks.length);
            })
          : [];
      },
    },
  ];
}
