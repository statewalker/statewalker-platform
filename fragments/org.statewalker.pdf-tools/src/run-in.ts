// The server part of fragments whose commands have a Worker of its own work on the files of one call,
// which the host's Worker Loader loads (`bindings: { loader: "own" }`). The libraries can't be
// interrupted, so a file made to keep one busy is stopped with its Worker, and the host goes on. A
// library entry (`@statewalker/fragment.pdf-tools/tools-server`).

import type { ServerContext } from "@statewalker/core.sdk";
import { converse, type LentFile, StorageFailed, within } from "@statewalker/fragment.ocr/ranges";
import { type JobOf, type LimitsOf, NOT_WRITTEN, type RefusalOf, TAKE } from "./lend.js";
import type { HeadOf } from "./serving.js";
import { inTurn } from "./turns.js";

/** A loaded Worker as its host gives it; `dispose` (CellB) ends it at once, whatever it does. */
type Loaded = ReturnType<NonNullable<ServerContext["loader"]>["get"]> & {
  dispose?(): void;
  [Symbol.dispose]?(): void;
};

/** The Worker that does a job: its name, its one module, and the compiled ones beside it. */
export interface WorkerSource {
  id: string;
  source: string;
  wasm?: () => Record<string, Uint8Array>;
}

/** WebAssembly as a build writes it into a module. */
export const unpacked = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

const refused = <R extends string>(reason: R): { refused: RefusalOf<R> } => ({
  refused: { reason },
});

/** Has the Worker do the job with the files lent. `often`: how many times longer than others it may
 * take. */
export async function runIn<Task, Limits extends LimitsOf, Reason extends string>(
  { loader, ask }: ServerContext,
  file: LentFile,
  job: JobOf<Task, Limits>,
  { id, source, wasm = () => ({}) }: WorkerSource,
  often = 1,
): Promise<
  { count: number } | { refused: RefusalOf<Reason | "too-large" | "busy" | "not-on-this-host"> }
> {
  const { limits } = job;
  if (!loader) return refused("not-on-this-host");
  if (file.size > limits.size) return refused("too-large");
  const own = often * (limits.time + (limits.perMB * file.size) / 1024 ** 2);
  const time = Math.min(limits.longest, own);
  const turn = 2 * limits.longest;
  const answer = await inTurn(turn, async () => {
    // one at a time, so under one name: workerd ends none, and keeps each name in memory
    const worker = loader.get(
      id,
      () =>
        ({
          compatibilityDate: "2026-02-24",
          mainModule: "worker.js",
          modules: {
            "worker.js": source,
            ...Object.fromEntries(
              Object.entries(wasm()).map(([name, its]) => [name, { wasm: its }]),
            ),
          },
          globalOutbound: null,
          limits: { cpuMs: time },
        }) as never,
    ) as Loaded;
    let told: { count: number } | { refused: RefusalOf<Reason> } = { count: 0 };
    try {
      const working = converse<HeadOf<{ last: boolean }, Reason>>(
        { ask },
        worker.getEntrypoint(),
        job,
        file,
        time,
        async (head, body) => {
          if ("last" in head) await ask(TAKE, [file.token, head, body]);
          else told = head;
          return true;
        },
      );
      // "late", or nothing in all that time: too much for it
      return (await within(working, turn, "late")) === "late" ? refused("too-large") : told;
    } catch (e) {
      if (e instanceof StorageFailed || heldUp(e)) throw e;
      // the Worker ended: out of memory, or stopped by the host's own limit
      return refused("too-large");
    } finally {
      if (worker.dispose) worker.dispose();
      else worker[Symbol.dispose]?.();
    }
  });
  return answer ?? refused("busy");
}

/** What was made could not be written. */
const heldUp = (e: unknown) => String((e as Error)?.message).includes(NOT_WRITTEN);
