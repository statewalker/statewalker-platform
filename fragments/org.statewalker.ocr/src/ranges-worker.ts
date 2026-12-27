// The Worker's side of ranges.ts: a file whose bytes it asks for, and a PDF opened on it. PDF.js
// asks for what it needs of the file and keeps it (patches/unpdf.patch: no more than that), so the
// PDF is opened anew after a while (`PdfFile.fresh`).

import { getResolvedPDFJS } from "unpdf";

export interface RangeFile {
  size: number;
  /** Bytes `start` to `end`. */
  get(start: number, end: number): Promise<Uint8Array>;
}

/** What a loaded Worker that works on a file has: its entrypoint's one method. The host gives it
 * the functions, and calls of them go back to the host. */
export interface FileWorker {
  work(ask: unknown, size: number, get: RangeFile["get"], send: Told): Promise<void>;
}
/** Tells the host what was found; false when it wants no more. */
export type Told = (head: object, body: Uint8Array) => Promise<boolean>;

/** Tells the host, once it took what it was told before: one is on its way while the next is made. */
export type Send = (head: object, body?: Uint8Array) => Promise<void>;

/** The host wants no more. */
class Enough extends Error {}

/** A `FileWorker`'s work: runs `its` on the file. */
export async function working(
  size: number,
  get: RangeFile["get"],
  told: Told,
  its: (file: RangeFile, send: Send) => Promise<void>,
): Promise<void> {
  let before: Promise<boolean> = Promise.resolve(true);
  const taken = async () => {
    if (!(await before)) throw new Enough();
  };
  const send: Send = async (head, body = new Uint8Array(0)) => {
    await taken();
    before = told(head, body);
    // it is heard at the next
    before.catch(() => undefined);
  };
  const file: RangeFile = {
    size,
    get: async (start, end) => (end > start ? get(start, end) : new Uint8Array(0)),
  };
  try {
    await its(file, send);
    await taken();
  } catch (e) {
    if (!(e instanceof Enough)) throw e;
  }
}

/** A file that is in memory. */
export const inMemory = (bytes: Uint8Array): RangeFile => ({
  size: bytes.length,
  get: async (start, end) => bytes.slice(start, end),
});

/** A PDF up to so large is read at once: PDF.js asks for one piece after the other, and each may
 * take its storage a while. */
const WHOLE = 8 * 1024 * 1024;

/** A small file, read whole at the first `get`. */
function atOnce(file: RangeFile): RangeFile {
  if (file.size > WHOLE) return file;
  let whole: Promise<Uint8Array> | undefined;
  return {
    size: file.size,
    async get(start, end) {
      whole ??= file.get(0, file.size);
      return (await whole).slice(start, end);
    },
  };
}

/** The least PDF.js asks for. */
const CHUNK = 32 * 1024;
/** The PDF is opened anew when PDF.js holds so much of it, and twice what opening it took. */
const HOLDS = 32 * 1024 * 1024;
/** The most PDF.js may ask for to open a PDF, or for one page: more is no PDF for this reader, or a
 * damaged one, which PDF.js looks through whole. */
const ASKS = 128 * 1024 * 1024;

/** Whether this host compiles WebAssembly from bytes: Workers refuse. */
function compiles(): boolean {
  try {
    return !!new WebAssembly.Module(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0));
  } catch {
    return false;
  }
}

type Pdf = Awaited<
  ReturnType<Awaited<ReturnType<typeof getResolvedPDFJS>>["getDocument"]>["promise"]
>;

export interface PdfFile {
  /** The PDF, opened anew when PDF.js holds much of the file: ask for it before each page. */
  fresh(): Promise<Pdf>;
  /** What `work` gives, or an error when the file can't be read any more. */
  guarded<T>(work: Promise<T>): Promise<T>;
  /** Whether its storage failed, or gave too much at once: no page can be read any more. */
  lost(): boolean;
  close(): Promise<void>;
}

/** A PDF read by ranges; opened at the first `fresh`. `options` are PDF.js's. */
export function openPdf(stored: RangeFile, options: object = {}): PdfFile {
  const file = atOnce(stored);
  let pdf: Pdf | undefined;
  let held = 0;
  /** What was held when the PDF was open, and at the last page. */
  let [opened, before] = [0, 0];
  let fail: (e: unknown) => void = () => {};
  let lost = false;
  const failed = new Promise<never>((_, reject) => {
    fail = (e) => {
      lost = true;
      reject(e);
    };
  });
  failed.catch(() => undefined);
  const guarded = <T>(work: Promise<T>) => {
    work.catch(() => undefined);
    return Promise.race([work, failed]);
  };
  const open = async () => {
    const { getDocument, PDFDataRangeTransport } = await getResolvedPDFJS();
    class Ranges extends PDFDataRangeTransport {
      #ended = false;
      override requestDataRange(start: number, end: number) {
        held += end - start;
        if (held - before > ASKS) return fail(new Error("Too much of the file is needed at once"));
        file.get(start, end).then((bytes) => {
          if (!this.#ended) this.onDataRange(start, bytes);
        }, fail);
      }
      override abort() {
        this.#ended = true;
      }
    }
    return getDocument({
      range: new Ranges(file.size, null),
      rangeChunkSize: CHUNK,
      disableAutoFetch: true,
      disableStream: true,
      verbosity: 0,
      useSystemFonts: true,
      useWasm: compiles(),
      ...options,
    });
  };
  const close = async () => {
    const its = pdf;
    pdf = undefined;
    await its?.loadingTask.destroy().catch(() => {});
  };
  return {
    async fresh() {
      if (pdf && held < Math.max(HOLDS, 2 * opened)) {
        before = held;
        return pdf;
      }
      await close();
      held = before = 0;
      const task = await open();
      try {
        pdf = await guarded(task.promise);
      } catch (e) {
        await task.destroy().catch(() => {});
        throw e;
      }
      opened = before = held;
      return pdf;
    },
    guarded,
    lost: () => lost,
    close,
  };
}
