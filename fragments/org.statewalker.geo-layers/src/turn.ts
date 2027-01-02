// An MBTiles file written again as PMTiles: a job, as it takes minutes for a large one. Its step runs in
// the app runtime with the rights of the one who asked: that is where files are read and written.

import {
  Access,
  type Ctx,
  fail,
  Jobs,
  nameOf,
  type StepScope,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "@statewalker/core.sdk";
import { isStill, type Stored, stampOf } from "@statewalker/geo.shape-tiles";
import { begins, NotTiles, turned } from "@statewalker/geo.tile-archives";
import { FileContent } from "@statewalker/system.files/api";
import { ID, TurnTiles } from "./api.js";
import { readerOf } from "./archives.js";
import type { Turns } from "./tokens.js";

export interface TurnParams {
  file: string;
  to: string;
  /** What the file was when it was asked for. */
  stamp: string;
}
export type Turned = { file: string; tiles: number; bytes: number };

export class TurnFlow extends WorkflowEntrypoint<TurnParams> {
  async run(event: WorkflowEvent<TurnParams>, step: WorkflowStep): Promise<Turned> {
    const { runtime } = this.env;
    if (!runtime) throw new Error("It is a job");
    return step.do(
      "turn",
      { timeout: "2 hours", retries: { limit: 2, delay: "5 seconds" } },
      async () => (await runtime("turn", { ...event.payload })) as Turned,
    );
  }
}

const MBTILES = /\.mbtiles$/i;

export async function turn(
  ctx: Ctx,
  { file, to = file.replace(MBTILES, ".pmtiles") }: { file: string; to?: string },
  jobs: Turns,
) {
  const access = ctx.get(Access);
  const name = { file: nameOf(file) };
  access.assert(file, "read", ctx);
  if (!MBTILES.test(file)) return fail(TurnTiles, "not-mbtiles", name);
  if (!/\.pmtiles$/i.test(to)) return fail(TurnTiles, "not-pmtiles", { file: nameOf(to) });
  access.assert(to, "write", ctx);
  const contentOf = (uri: string): Stored => ctx.workspace.resource(uri).require(FileContent);
  const from = contentOf(file);
  const its = await stampOf(from);
  if (!its) return fail(TurnTiles, "not-found", name);
  // refused now, not by the job
  try {
    await begins(readerOf(from), its.size);
  } catch (e) {
    if (!(e instanceof NotTiles)) throw e;
    return fail(TurnTiles, "no-tiles", { ...name, reason: e.message });
  }
  const into = contentOf(to);
  if (await into.files.stats(into.path)) return fail(TurnTiles, "exists", { file: nameOf(to) });
  if (!ctx.workspace.registry.has(Jobs.id)) return fail(TurnTiles, "no-jobs", {});
  const title = await ctx.t("turning", "{name} as PMTiles", { name: name.file });
  return { job: await jobs.start(title, { file, to, stamp: its.stamp }), file: to };
}

/** So often it is looked whether it was cancelled, in ms. */
const LOOK = 3000;

export const steps = {
  async turn({ workspace, caller, job }: StepScope, { file, to, stamp }: TurnParams) {
    const access = workspace.require(Access);
    const as = caller ? { caller } : {};
    const may = () => {
      if (!caller) return;
      access.assert(file, "read", as);
      access.assert(to, "write", as);
    };
    may();
    const from: Stored = workspace.resource(file).require(FileContent);
    const target = workspace.resource(to);
    const { files, path }: Stored = target.require(FileContent);
    const now = await stampOf(from);
    const still = () => new Error(`"${nameOf(file)}" was changed or removed meanwhile`);
    if (now?.stamp !== stamp) throw still();
    const plan = await turned(readerOf(from), now.size).catch((e) => {
      throw e instanceof NotTiles ? new Error(`"${nameOf(file)}" can't be read: ${e.message}`) : e;
    });
    const jobs = workspace.require(Jobs);
    const partial = path.replace(/[^/]*$/, (name) => `.${name}.${ID}.part`);
    async function* bytes() {
      let looked = Date.now();
      for await (const part of plan.bytes()) {
        if (Date.now() - looked > LOOK) {
          looked = Date.now();
          const { cancelling, ended } = await jobs.get(job.id, as);
          if (cancelling || ended !== undefined) throw new Error("It was cancelled");
        }
        yield part;
      }
    }
    try {
      await files.write(partial, bytes());
      if (!(await isStill(from, stamp))) throw still();
      // somebody may have put one there, or been taken the right to, while it was written
      may();
      if (await files.stats(path)) throw new Error(`"${nameOf(to)}" is there already`);
      if (!(await files.move(partial, path))) throw new Error(`"${nameOf(to)}" can't be written`);
    } catch (e) {
      await files.remove(partial).catch(() => {});
      throw e;
    }
    target.changed();
    return { file: to, tiles: plan.tiles, bytes: plan.size } satisfies Turned;
  },
};
