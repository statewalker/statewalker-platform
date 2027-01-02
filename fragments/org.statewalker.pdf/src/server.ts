// The fragment's server part, the package's `./server` entry: reads a PDF in a Worker of its own,
// which the host's Worker Loader loads (`bindings: { loader: "own" }`). PDF.js can't be interrupted,
// so a PDF made to keep it busy is stopped with its Worker, and the host goes on. A Worker that read a
// PDF well reads the next (kept.ts).

import { defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { converse, type LentFile, StorageFailed, within } from "@statewalker/fragment.ocr/ranges";
import { UNREADABLE, type UnreadableReason } from "@statewalker/system.files/api";
import type { PdfReaderApi, PdfText } from "./api.js";
import reader, { id } from "./generated/reader.js";
import { end, keep, type Loaded, takeKept } from "./kept.js";
import { LIMITS, type Limits } from "./pages.js";
import { inTurn } from "./turns.js";

/** How long the host waits after the reader's own limit. */
const GRACE = 2000;

async function readAlone(
  loader: NonNullable<ServerContext["loader"]>,
  owner: string,
  ask: ServerContext["ask"],
  file: LentFile,
  limits: Limits,
  /** When its turn ends. */
  until: number,
): Promise<PdfText> {
  const kept = takeKept(loader, owner);
  let worker = kept?.worker;
  let well = false;
  try {
    // under one name: CellB loads it anew once it is ended, and workerd, which ends none and keeps
    // each name in memory, keeps this one
    worker ??= loader.get(
      id,
      () =>
        ({
          compatibilityDate: "2026-02-24",
          mainModule: "reader.js",
          modules: { "reader.js": reader },
          globalOutbound: null,
          limits: { cpuMs: limits.time },
        }) as never,
    ) as Loaded;
    let text: PdfText | undefined;
    const reading = converse<{ reason?: UnreadableReason }>(
      { ask },
      worker.getEntrypoint(),
      limits,
      file,
      limits.time + GRACE,
      async ({ reason }, body) => {
        text = reason
          ? refused(UNREADABLE.find((r) => r === reason) ?? "damaged")
          : JSON.parse(new TextDecoder().decode(body));
        return false;
      },
    );
    // one that takes too long by itself is late long before
    const longest = Math.min(limits.time + limits.storage + GRACE, until - Date.now());
    if (!(await within(reading, longest, undefined)))
      throw new StorageFailed("The file's storage is too slow");
    well = !!text && !("reason" in text);
    // late; CellB doesn't say either when a Worker ended by itself
    if (text || !kept) return text ?? refused("too-large");
  } catch (e) {
    // it may be read another time
    if (e instanceof StorageFailed) throw e;
    // the Worker ended: out of memory, or stopped by the host's own limit
    if (!kept) return refused("too-large");
  } finally {
    // after a refusal PDF.js may still be at work
    if (worker && well) keep(kept ?? { worker, loader, owner, files: 0, bytes: 0 }, file.size);
    else if (worker) end(worker);
  }
  // the files before may be why: once more, in a Worker of its own
  return readAlone(loader, owner, ask, file, limits, until);
}

const refused = (reason: UnreadableReason): PdfText => ({ reason });

const methods = {
  /** The text of a PDF, or why there is none. */
  async read(
    { loader, appRuntime, ask }: ServerContext,
    file: LentFile,
    limits: Partial<Limits> = {},
  ): Promise<PdfText> {
    const its = { ...LIMITS, ...limits };
    if (!loader) return refused("not-on-this-host");
    if (file.size > its.size) return refused("too-large");
    its.time = Math.max(
      its.time,
      Math.min(its.longest, its.time + (its.perMB * file.size) / (1024 * 1024)),
    );
    // it may be read twice, by a kept Worker first
    const turn = 2 * (its.time + GRACE) + its.storage;
    const answer = await inTurn(appRuntime, turn, () =>
      readAlone(loader, appRuntime, ask, file, its, Date.now() + turn),
    );
    return answer ?? refused("busy");
  },
} satisfies ServerOf<PdfReaderApi>;

export const server = defineServer(methods);
