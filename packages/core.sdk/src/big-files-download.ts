// The download of a big file (statewalker/statewalker-root#1368): a Workflow that copies a file of
// the web, or chosen ranges of it, into the fragment's big files (big-files.ts). A fragment declares
// it with its others and starts it as a job:
//
//   export const server = defineServer({
//     fetchMap: (ctx, url: string) =>
//       ctx.jobs?.start(Download, { title: "A map", params: { url, to: "maps/world.pmtiles" } }),
//   }, { workflows: { download: Download } });
//   defineFragment({ id, bindings: { bigFiles: true }, server, … });
//
// Each part of the file is a step: a broken connection repeats that part, and a host that restarts
// goes on with the parts it has not. A step holds one part in memory. Every answer must be of the
// version of the source that the download began with, so a source that changes ends it, and the old
// and the new are never mixed. A download that fails or is cancelled leaves nothing behind.
//
// `writePlan` says which ranges of the source the new file is made of, and what stands before them:
// how a region is cut out of a map of the world. The plan is a big file too, as it may be larger
// than a Workflow's params; each step reads the piece of it that concerns its part.
//
// The Worker sends the requests: a fragment that takes addresses from people decides which ones.

import {
  type BigFileInfo,
  type BigFilePart,
  type BigFiles,
  MAX_PART,
  MAX_PARTS,
} from "./big-files.js";
import {
  fillParams,
  WorkflowEntrypoint,
  type WorkflowEnv,
  type WorkflowEvent,
  type WorkflowStep,
} from "./index.js";

/** What a download says when it can't go on; a fragment gives them in its starter's language. */
export interface DownloadTexts {
  /** The source is not the one the download began with. `{host}` */
  changed: string;
  /** The source refuses, or has no such file. `{host}`, `{status}` */
  refused: string;
  /** The source gives no parts of a file. `{host}` */
  whole: string;
}

const TEXTS: DownloadTexts = {
  changed: "The file at {host} changed while it was being downloaded. Start the download again.",
  refused: "{host} did not give the file (answer {status}).",
  whole: "{host} gives files as a whole only, and this one is too large for that.",
};

export interface DownloadParams {
  /** Where the file is. */
  url: string;
  /** The name of the new big file; one of that name is replaced once the download is complete. */
  to: string;
  /** What is noted with it. `download`, the job's id, is added. */
  metadata?: Record<string, string>;
  /** The source's version (`sourceOf`), when something was read of it before, such as the plan. */
  version?: string;
  /** The big file that says which ranges to take (`writePlan`); deleted when the download ends. */
  plan?: string;
  texts?: DownloadTexts;
  /** How often a part is tried again, and the wait before the first time (ms), which doubles: 10
   * times from one second, so that a connection may be away for a quarter of an hour. */
  retries?: { limit: number; delay: number };
}

/** A file of the web, as it is now. */
export interface DownloadSource {
  size: number;
  /** Its ETag, or when it was last changed: another version is another file. */
  version: string;
  /** Whether the source gives ranges of it. */
  ranges: boolean;
}

/** What a download failed of, for good: no step is tried again for it. */
type Refusal = { refused: keyof DownloadTexts; status?: number };
class Refused extends Error {
  constructor(readonly why: Refusal) {
    super(why.refused);
  }
}

// ---- the source -------------------------------------------------------------------------------

/** How long the source may be silent (ms) before the request is sent again. */
const SILENCE = 30_000;

/** What tells this version of the source from another: its size at least. */
const versionOf = (headers: Headers, size: number | undefined) =>
  headers.get("etag") ?? headers.get("last-modified") ?? `${size} bytes`;

/** Requests bytes `from` up to `to` (not included) of `url`, which has to be version `version`. */
async function ask(
  url: string,
  from: number,
  to: number,
  { version, signal }: { version?: string; signal?: AbortSignal },
): Promise<{ response: Response; size?: number; alive(): void; end(): void }> {
  const silent = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => silent.abort(new Error("The source is silent")), SILENCE);
  };
  const end = () => clearTimeout(timer);
  const stop = () => silent.abort(signal?.reason);
  signal?.addEventListener("abort", stop, { once: true });
  const done = () => {
    end();
    signal?.removeEventListener("abort", stop);
  };
  alive();
  try {
    signal?.throwIfAborted();
    const response = await fetch(url, {
      headers: {
        range: `bytes=${from}-${to - 1}`,
        "accept-encoding": "identity",
        // a weak ETag matches nothing: the answer's is compared below all the same
        ...(version?.startsWith('"') ? { "if-match": version } : {}),
      },
      signal: silent.signal,
    });
    const { status, headers } = response;
    const refuse = async (why: Refusal | undefined) => {
      await response.body?.cancel().catch(() => {});
      if (why) throw new Refused(why);
      throw new Error(`The source answered ${status}`);
    };
    if (status === 412 || (status === 416 && version !== undefined))
      await refuse({ refused: "changed" });
    if (status !== 200 && status !== 206)
      await refuse(
        status >= 500 || status === 408 || status === 425 || status === 429
          ? undefined
          : { refused: "refused", status },
      );
    const total = /\/(\d+)$/.exec(headers.get("content-range") ?? "")?.[1];
    const whole = status === 200 ? headers.get("content-length") : undefined;
    const size = (total ?? whole) ? Number(total ?? whole) : undefined;
    if (version !== undefined && versionOf(headers, size) !== version)
      await refuse({ refused: "changed" });
    return { response, alive, end: done, ...(size !== undefined ? { size } : {}) };
  } catch (e) {
    done();
    throw e;
  }
}

/** The file at `url` as it is now: its size, its version, and whether it can be had in parts. */
export async function sourceOf(url: string, signal?: AbortSignal): Promise<DownloadSource> {
  const { response, size, end } = await ask(url, 0, 1, { ...(signal ? { signal } : {}) });
  try {
    if (size === undefined) throw new Error("The source does not say how large the file is");
    return { size, version: versionOf(response.headers, size), ranges: response.status === 206 };
  } finally {
    end();
    await response.body?.cancel().catch(() => {});
  }
}

/** A piece of a part: `length` bytes of the source from `from`, for the part's byte `at`. */
interface Piece {
  at: number;
  from: number;
  length: number;
}

/** Downloads `pieces`, in the source's order, into `out` with one request from the first to the
 * last; what lies between two of them is dropped as it comes. */
async function fetchPieces(
  url: string,
  pieces: readonly Piece[],
  out: Uint8Array,
  options: { version: string; ranges: boolean; signal?: AbortSignal },
): Promise<void> {
  const from = (pieces[0] as Piece).from;
  const to = Math.max(...pieces.map((p) => p.from + p.length));
  const { response, alive, end } = await ask(url, from, to, options);
  let at = response.status === 200 ? 0 : from;
  try {
    // a source that stopped giving ranges would send the whole file for each part
    if (response.status === 200 && options.ranges) throw new Refused({ refused: "whole" });
    const reader = response.body?.getReader();
    let next = 0;
    while (reader && at < to) {
      const { done, value } = await reader.read();
      if (done) break;
      alive();
      const upTo = at + value.length;
      // the pieces that begin before this chunk ends; those it finishes are not looked at again
      for (let i = next; i < pieces.length; i++) {
        const p = pieces[i] as Piece;
        if (p.from >= upTo) break;
        const a = Math.max(p.from, at);
        const b = Math.min(p.from + p.length, upTo);
        if (a < b) out.set(value.subarray(a - at, b - at), p.at + a - p.from);
        if (i === next && p.from + p.length <= upTo) next++;
      }
      at = upTo;
    }
  } finally {
    end();
    await response.body?.cancel().catch(() => {});
  }
  if (at < to) throw new Error("The answer of the source was cut short");
}

/** Bytes `offset` to `offset + length` of the file at `url`, once it is still of `version`
 * (`sourceOf`): what a plan is made of, such as the table of contents of a map of the world. */
export async function readSource(
  url: string,
  { offset, length }: PlanRange,
  version: string,
  options: { signal?: AbortSignal; texts?: DownloadTexts } = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(length);
  try {
    await fetchPieces(url, [{ at: 0, from: offset, length }], out, {
      version,
      ranges: true,
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (e) {
    throw e instanceof Refused ? new Error(wordsOf(url, e.why, options.texts)) : e;
  }
  return out;
}

const wordsOf = (url: string, { refused, status }: Refusal, texts?: DownloadTexts) =>
  fillParams({ ...TEXTS, ...texts }[refused], { host: new URL(url).host, status: status ?? "" });

/** How much more than its bytes a part may download so as to ask less often. */
const EXTRA = 0.05;
/** The requests of one part that run at once. */
const AT_ONCE = 4;

/** `pieces` of a part, in the source's order, as requests: the smallest gaps between them are
 * downloaded too, up to a twentieth of the part, as each request costs more than they do. */
export function requestsFor(pieces: readonly Piece[]): Piece[][] {
  const sorted = [...pieces].sort((a, b) => a.from - b.from);
  const gaps = sorted.slice(1).map((p, i) => {
    const before = sorted[i] as Piece;
    return { i: i + 1, gap: Math.max(0, p.from - before.from - before.length) };
  });
  let spare = sorted.reduce((n, p) => n + p.length, 0) * EXTRA;
  const joined = new Set<number>();
  for (const { i, gap } of gaps.sort((a, b) => a.gap - b.gap)) {
    if (gap > spare) break;
    spare -= gap;
    joined.add(i);
  }
  const out: Piece[][] = [];
  sorted.forEach((p, i) => {
    if (joined.has(i)) out.at(-1)?.push(p);
    else out.push([p]);
  });
  return out;
}

// ---- the plan ---------------------------------------------------------------------------------

/** A range of the source: what the new file has of it, one after another. */
export interface PlanRange {
  offset: number;
  length: number;
}

// A plan's file: a header of six numbers (its mark, the part's size, the new file's size, the
// number of parts, of pieces, and of bytes of the front), then for each part the number of its
// first piece (and, last, of all pieces), then three numbers a piece, then the front. All numbers
// are 64-bit floats, the low byte first.
const MARK = 0x5357_504c;
const HEADER = 6;
const NUMBER = 8;

/** The size of the parts of a file of `size` bytes: 16 MiB, more for one of above 150 GB. */
export function partSizeOf(size: number): number {
  const MIB = 2 ** 20;
  const least = Math.ceil(size / (MAX_PARTS - 100) / MIB) * MIB;
  const part = Math.max(16 * MIB, least);
  if (part > MAX_PART) throw new RangeError("The file is too large for the store");
  return part;
}

const numbers = (list: readonly number[]) => {
  const view = new DataView(new ArrayBuffer(list.length * NUMBER));
  list.forEach((n, i) => {
    view.setFloat64(i * NUMBER, n, true);
  });
  return new Uint8Array(view.buffer);
};
const numbersIn = (bytes: Uint8Array): number[] => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Array.from({ length: bytes.byteLength / NUMBER }, (_, i) =>
    view.getFloat64(i * NUMBER, true),
  );
};

/** Writes, as the big file `name`, the plan of a file made of `front`, then of `ranges` of the
 * source in this order. Answers the size of the file to be. */
export async function writePlan(
  files: BigFiles,
  name: string,
  ranges: readonly PlanRange[],
  front: Uint8Array = new Uint8Array(0),
  partSize?: number,
): Promise<number> {
  const size = ranges.reduce((n, r) => n + r.length, front.length);
  const part = partSize ?? partSizeOf(size);
  const parts = Math.ceil(size / part);
  const first: number[] = [];
  const pieces: number[] = [];
  let at = front.length;
  for (const { offset, length } of ranges) {
    // a range that goes over a part's end is cut there
    for (let done = 0; done < length; ) {
      const k = Math.floor((at + done) / part);
      const n = Math.min(length - done, (k + 1) * part - at - done);
      while (first.length <= k) first.push(pieces.length / 3);
      const before = pieces.length - 3;
      if (
        before >= (first[k] as number) * 3 &&
        (pieces[before + 1] as number) + (pieces[before + 2] as number) === offset + done
      )
        pieces[before + 2] = (pieces[before + 2] as number) + n;
      else pieces.push(at + done - k * part, offset + done, n);
      done += n;
    }
    at += length;
  }
  while (first.length <= parts) first.push(pieces.length / 3);
  const head = numbers([MARK, part, size, parts, pieces.length / 3, front.length, ...first]);
  const body = numbers(pieces);
  const plan = new Uint8Array(head.length + body.length + front.length);
  plan.set(head);
  plan.set(body, head.length);
  plan.set(front, head.length + body.length);
  await files.put(name, plan);
  return size;
}

const MISSING = "The download's plan is gone";

async function planIn(files: BigFiles, name: string) {
  const read = async (from: number, count: number) => {
    const bytes = await files.read(name, { offset: from * NUMBER, length: count * NUMBER });
    if (bytes?.length !== count * NUMBER) throw new Error(MISSING);
    return numbersIn(bytes);
  };
  const [mark, partSize = 0, size = 0, parts = 0, pieces = 0, front = 0] = await read(0, HEADER);
  if (mark !== MARK) throw new Error(`${name} is not a download's plan`);
  const table = HEADER + parts + 1;
  return {
    partSize,
    size,
    /** The pieces of part `k` (from 0), and what it has of the front. */
    async part(k: number): Promise<{ pieces: Piece[]; front?: Uint8Array }> {
      const [a = 0, b = 0] = await read(HEADER + k, 2);
      const list = b > a ? await read(table + a * 3, (b - a) * 3) : [];
      const out: Piece[] = [];
      for (let i = 0; i < list.length; i += 3)
        out.push({
          at: list[i] as number,
          from: list[i + 1] as number,
          length: list[i + 2] as number,
        });
      const from = k * partSize;
      if (front <= from) return { pieces: out };
      const bytes = await files.read(name, {
        offset: (table + pieces * 3) * NUMBER + from,
        length: Math.min(front - from, partSize),
      });
      if (!bytes) throw new Error(MISSING);
      return { pieces: out, front: bytes };
    },
  };
}

// ---- the steps --------------------------------------------------------------------------------

/** Where a download notes the upload it began, so that whatever ends it can drop its parts. */
const noteOf = (id: string) => `.downloads/${id}`;

/** What the first step learned, for the others. */
interface Begun {
  size: number;
  version: string;
  ranges: boolean;
  partSize: number;
  upload: string;
}

/** Drops what download `id` left: its parts, its plan (`its`, or the one it noted) and its note. */
export async function dropDownload(files: BigFiles, id: string, its?: string): Promise<void> {
  let plan = its;
  const note = await files.read(noteOf(id));
  if (note) {
    const { to, upload, ...noted } = JSON.parse(new TextDecoder().decode(note));
    plan ??= noted.plan;
    // an upload that is complete, or dropped already, is not there any more
    await files.abort(to, upload).catch(() => {});
  }
  await files.delete([noteOf(id), ...(plan ? [plan] : [])]);
}

/** How long after it began (ms) a download surely has ended: no host keeps its parts that long. */
const LONG_AGO = 14 * 86_400_000;

/** Drops what downloads left whose run was ended without a word. */
async function forgetOld(files: BigFiles): Promise<void> {
  for (const { name, uploaded } of await files.list(noteOf("")))
    if (Date.now() - uploaded.getTime() > LONG_AGO)
      await dropDownload(files, name.slice(noteOf("").length));
}

/** The engine's own end of a run, which goes on later: nothing is to be dropped. */
const rests = (e: unknown) =>
  (e as Error | undefined)?.name === "WorkflowAbortedError" ||
  String((e as Error | undefined)?.message).startsWith("WorkflowAbortedError");

/** Downloads `params.url` in steps of a Workflow's run: what `Download` does, for a Workflow that
 * does more. `id` is the download's: the run's own, with something added when it has several. */
export async function download(
  env: Pick<WorkflowEnv, "bigFiles" | "job">,
  step: WorkflowStep,
  id: string,
  params: DownloadParams,
): Promise<BigFileInfo> {
  const { url, to, plan } = params;
  const files = env.bigFiles;
  if (!files) throw new Error("This host has no store for big files");
  const signal = env.job?.signal;
  const { limit, delay } = params.retries ?? { limit: 10, delay: 1000 };
  const retries = { retries: { limit, delay, backoff: "exponential" as const } };

  /** A step that answers a refusal instead of being tried again for it. */
  const doing = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
    const out = await step.do<{ value?: T; refused?: Refusal }>(`${id}: ${name}`, retries, () =>
      run().then(
        (value) => ({ value }),
        (e) => {
          if (e instanceof Refused) return { refused: e.why };
          throw e;
        },
      ),
    );
    if (out.refused) throw new Error(wordsOf(url, out.refused, params.texts));
    return out.value as T;
  };

  try {
    const begun = await doing("begin", async (): Promise<Begun> => {
      const source = await sourceOf(url, signal);
      if (params.version !== undefined && source.version !== params.version)
        throw new Refused({ refused: "changed" });
      const planned = plan ? await planIn(files, plan) : undefined;
      const size = planned?.size ?? source.size;
      const partSize = planned?.partSize ?? partSizeOf(size);
      if (!source.ranges && (planned || size > partSize)) throw new Refused({ refused: "whole" });
      await forgetOld(files);
      // a try before this one may have begun an upload: it is begun again
      const before = await files.read(noteOf(id));
      if (before) await files.abort(to, JSON.parse(new TextDecoder().decode(before)).upload);
      const upload = await files.begin(to, { ...params.metadata, download: id });
      await files.put(noteOf(id), new TextEncoder().encode(JSON.stringify({ to, upload, plan })));
      return { size, version: source.version, ranges: source.ranges, partSize, upload };
    });
    const { size, partSize, upload } = begun;
    const count = Math.max(1, Math.ceil(size / partSize));
    let done = 0;
    const parts: BigFilePart[] = [];
    const part = async (k: number) => {
      const length = Math.min(partSize, size - k * partSize);
      parts[k] = await doing(`part ${k + 1}`, async () => {
        const bytes = new Uint8Array(length);
        const its = plan
          ? await (await planIn(files, plan)).part(k)
          : { pieces: length ? [{ at: 0, from: k * partSize, length }] : [], front: undefined };
        if (its.front) bytes.set(its.front);
        const queue = requestsFor(its.pieces);
        // one that fails ends the others: the step is tried again as a whole
        const failed = new AbortController();
        const stop = () => failed.abort(signal?.reason);
        signal?.addEventListener("abort", stop, { once: true });
        const take = async () => {
          for (let next = queue.shift(); next; next = queue.shift())
            await fetchPieces(url, next, bytes, { ...begun, signal: failed.signal });
        };
        const takes = Array.from({ length: Math.min(AT_ONCE, queue.length) }, () =>
          take().catch((e) => {
            failed.abort(e);
            throw e;
          }),
        );
        try {
          signal?.throwIfAborted();
          await Promise.all(takes);
        } finally {
          await Promise.allSettled(takes);
          signal?.removeEventListener("abort", stop);
        }
        return files.putPart(to, upload, k + 1, bytes);
      });
      done += length;
      await env.job?.progress({ done, total: size });
    };
    // one after another, so that the run holds one part in memory
    for (let k = 0; k < count; k++) await part(k);
    const made = await doing("complete", async () => {
      try {
        const info = await files.complete(to, upload, parts);
        return { ...info, uploaded: info.uploaded.getTime() };
      } catch (e) {
        // a try before this one completed it, and its answer was lost
        const info = await files.head(to);
        if (info?.metadata.download !== id) throw e;
        return { ...info, uploaded: info.uploaded.getTime() };
      }
    });
    await dropDownload(files, id, plan);
    return {
      ...made,
      uploaded: new Date(made.uploaded),
      metadata: { ...params.metadata, download: id },
    };
  } catch (e) {
    if (!rests(e)) await dropDownload(files, id, plan).catch(() => {});
    throw e;
  }
}

/** The Workflow that downloads one file: declare it in the server part's `workflows`. */
export class Download extends WorkflowEntrypoint<DownloadParams> {
  static async cancelled({ bigFiles }: Pick<WorkflowEnv, "bigFiles">, id: string) {
    if (bigFiles) await dropDownload(bigFiles, id);
  }

  async run(event: WorkflowEvent<DownloadParams>, step: WorkflowStep) {
    const { name, size, etag } = await download(this.env, step, event.instanceId, event.payload);
    return { name, size, etag };
  }
}
