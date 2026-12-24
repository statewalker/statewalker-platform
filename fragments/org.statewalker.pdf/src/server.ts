// The fragment's server part, the package's `./server` entry: reads a PDF in a Worker of its own,
// which the host's Worker Loader loads (`bindings: { loader: true }`). PDF.js can't be interrupted,
// so a PDF made to keep it busy is stopped with its Worker, and the host goes on.

import { defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { UNREADABLE, type UnreadableReason } from "@statewalker/system.files/api";
import type { PdfReaderApi, PdfText } from "./api.js";
import reader from "./generated/reader.js";
import { LIMITS, type Limits } from "./pages.js";

/** A loaded Worker as its host gives it; `dispose` (CellB) ends it at once, whatever it does. */
type Loaded = ReturnType<NonNullable<ServerContext["loader"]>["get"]> & {
  dispose?(): void;
  [Symbol.dispose]?(): void;
};

/** How long the host waits after the reader's own limit, and the longest answer it takes. */
const GRACE = 2000;
const MAX_ANSWER = 64 * 1024 * 1024;

/** One PDF is read at a time: each may take a processor. */
let last: Promise<unknown> = Promise.resolve();

async function readAlone(
  loader: NonNullable<ServerContext["loader"]>,
  bytes: Uint8Array,
  limits: Limits,
): Promise<PdfText> {
  // a Worker of its own: its end ends no other reading
  const worker = loader.get(
    `pdf-reader:${crypto.randomUUID()}`,
    () =>
      ({
        compatibilityDate: "2026-02-24",
        mainModule: "reader.js",
        modules: { "reader.js": reader },
        globalOutbound: null,
        limits: { cpuMs: limits.time },
      }) as never,
  ) as Loaded;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = (async (): Promise<PdfText> => {
      const response = await worker.getEntrypoint().fetch("http://pdf/", {
        method: "POST",
        headers: { "x-limits": JSON.stringify(limits) },
        body: bytes as BodyInit,
      });
      const text = await response.text();
      if (response.ok && text.length <= MAX_ANSWER) return JSON.parse(text);
      return { reason: UNREADABLE.find((r) => r === text) ?? "damaged" };
    })();
    // its Worker is ended with the call still open
    answer.catch(() => undefined);
    const late = new Promise<PdfText>((resolve) => {
      timer = setTimeout(() => resolve({ reason: "too-large" }), limits.time + GRACE);
    });
    return await Promise.race([answer, late]);
  } catch {
    // the Worker ended: out of memory, or stopped by the host's own limit
    return { reason: "too-large" };
  } finally {
    clearTimeout(timer);
    if (worker.dispose) worker.dispose();
    else worker[Symbol.dispose]?.();
  }
}

const refused = (reason: UnreadableReason): PdfText => ({ reason });

const methods = {
  /** The text of the PDF in `bytes`, or why there is none. */
  read(
    { loader }: ServerContext,
    bytes: Uint8Array,
    limits: Partial<Limits> = {},
  ): Promise<PdfText> {
    const its = { ...LIMITS, ...limits };
    if (!loader) return Promise.resolve(refused("not-on-this-host"));
    if (bytes.length > its.size) return Promise.resolve(refused("too-large"));
    const answer = last.then(() => readAlone(loader, bytes, its));
    last = answer;
    return answer;
  },
} satisfies ServerOf<PdfReaderApi>;

export const server = defineServer(methods);
