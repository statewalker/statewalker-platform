// The fragment's server part, the package's `./server` entry: has a Worker of its own work on the
// files of one call, which the host's Worker Loader loads (`bindings: { loader: true }`). The
// library can't be interrupted, so a PDF made to keep it busy is stopped with its Worker, and the
// host goes on.

import { defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { converse, type LentFile, StorageFailed, within } from "@statewalker/fragment.ocr/ranges";

import { decoder, encoder } from "./generated/codec.js";
import drawerSource, { id as drawerId } from "./generated/drawer.js";
import workerSource, { id as workerId } from "./generated/worker.js";

import { BY_PDFIUM, type Head, type Job, type Refusal } from "./job.js";
import { NOT_WRITTEN, type PdfWorkApi, TAKE } from "./tokens.js";
import { inTurn } from "./turns.js";

/** A loaded Worker as its host gives it; `dispose` (CellB) ends it at once, whatever it does. */
type Loaded = ReturnType<NonNullable<ServerContext["loader"]>["get"]> & {
  dispose?(): void;
  [Symbol.dispose]?(): void;
};

const refused = (reason: Refusal["reason"]): { refused: Refusal } => ({ refused: { reason } });

const wasm = (base64: string) => ({
  wasm: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
});

const methods = {
  async run({ loader, shipped, ask }: ServerContext, file: LentFile, job: Job) {
    const { limits } = job;
    if (!loader) return refused("not-on-this-host");
    const byPdfium = BY_PDFIUM.includes(job.task.do);
    const pdfium = byPdfium ? await shipped?.read("pdfium.wasm") : undefined;
    if (byPdfium && !pdfium) return refused("not-on-this-host");
    if (file.size > limits.size) return refused("too-large");
    // each page is drawn, cut and read again
    const often = job.task.do === "redact" ? 3 : 1;
    const own = often * (limits.time + (limits.perMB * file.size) / 1024 ** 2);
    const time = Math.min(limits.longest, own);
    const turn = 2 * limits.longest;
    const answer = await inTurn(turn, async () => {
      // one at a time, so under one name: workerd ends none, and keeps each name in memory
      const worker = loader.get(
        byPdfium ? drawerId : workerId,
        () =>
          ({
            compatibilityDate: "2026-02-24",
            mainModule: "worker.js",
            modules: {
              "worker.js": byPdfium ? drawerSource : workerSource,
              "jpeg-decoder.wasm": wasm(decoder),
              "jpeg-encoder.wasm": wasm(encoder),
              ...(pdfium ? { "pdfium.wasm": { wasm: pdfium } } : {}),
            },
            globalOutbound: null,
            limits: { cpuMs: time },
          }) as never,
      ) as Loaded;
      let told: { count: number } | { refused: Refusal } = { count: 0 };
      try {
        const working = converse<Head>(
          { ask },
          worker.getEntrypoint(),
          job,
          file,
          time,
          async (head, body) => {
            if ("part" in head) await ask(TAKE, [file.token, head, body]);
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
  },
} satisfies ServerOf<PdfWorkApi>;

/** What was made could not be written. */
const heldUp = (e: unknown) => String((e as Error)?.message).includes(NOT_WRITTEN);

export const server = defineServer(methods);
