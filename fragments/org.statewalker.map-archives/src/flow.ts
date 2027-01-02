// The job that brings a base map: it writes the region's plan, copies the fonts and icons when they are
// not here (or who measured the heights), then the region itself, part by part (core.sdk `download`). Each is a step, so a host that
// stops goes on where it was. Ended before its time, it leaves nothing behind but the fonts.

import {
  type BigFiles,
  WorkflowEntrypoint,
  type WorkflowEnv,
  type WorkflowEvent,
  type WorkflowStep,
} from "@statewalker/core.sdk";
import {
  type DownloadTexts,
  download,
  dropDownload,
  writePlan,
} from "@statewalker/core.sdk/big-files";
import {
  fileOf,
  forgetJob,
  forgetLoading,
  type Noted,
  noted,
  noteLoading,
  PLANS,
} from "./archives.js";
import { copyAssets, copyHeightsSources } from "./assets.js";
import { openSource, planRegion } from "./plan.js";
import { readerOf, type World } from "./source.js";

export interface RegionParams extends Noted {
  id: string;
  bytes: number;
  world: World;
  /** Where the fonts and icons come from. */
  assets: string;
  texts?: DownloadTexts;
}

const planOf = (job: string) => `${PLANS}${job}`;

/** Drops what the job left. */
async function forget(files: BigFiles, job: string) {
  await dropDownload(files, job, planOf(job));
  await files.delete(planOf(job));
  await forgetJob(files, job);
}

/** The engine's own end of a run, which goes on later. */
const rests = (e: unknown) =>
  [(e as Error | undefined)?.name, String((e as Error | undefined)?.message)].some((s) =>
    s?.startsWith("WorkflowAbortedError"),
  );

export class RegionFlow extends WorkflowEntrypoint<RegionParams> {
  static async cancelled({ bigFiles }: Pick<WorkflowEnv, "bigFiles">, job: string) {
    if (bigFiles) await forget(bigFiles, job);
  }

  async run(event: WorkflowEvent<RegionParams>, step: WorkflowStep) {
    const { bigFiles: files, job } = this.env;
    if (!files) throw new Error("This host has no store for big files");
    const { id, world, assets, texts, bytes, ...note } = event.payload;
    const run = event.instanceId;
    const again = {
      retries: { limit: 5, delay: 1000, backoff: "exponential" as const },
      timeout: "15 minutes" as const,
    };
    try {
      await step.do("note", again, async () => {
        await noteLoading(files, id, note, bytes, run);
        await this.env.server("told");
      });
      await step.do("plan", again, async () => {
        const read = readerOf(world, job?.signal, texts);
        const plan = await planRegion(
          read,
          await openSource(read, note.heights),
          note.box,
          note.detail,
        );
        await writePlan(files, planOf(run), plan.ranges, await plan.front());
      });
      if (note.heights) await copyHeightsSources(files, step, world, job?.signal);
      else await copyAssets(files, step, assets, job?.signal);
      const { size } = await download(this.env, step, run, {
        url: world.url,
        version: world.version,
        to: fileOf(id, note.heights),
        plan: planOf(run),
        metadata: noted(note),
        ...(texts ? { texts } : {}),
      });
      await step.do("done", again, async () => {
        await forgetLoading(files, id);
        await this.env.server("told");
      });
      return { id, name: note.name, bytes: size };
    } catch (e) {
      if (!rests(e)) {
        await forget(files, run).catch(() => {});
        await this.env.server("told").catch(() => {});
      }
      throw e;
    }
  }
}
