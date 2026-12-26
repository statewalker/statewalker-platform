// The two Workers as the server part runs them, on the host's Worker Loader (`bindings: { loader:
// true }`): neither PDF.js nor Tesseract can be interrupted, and a file is not trusted. Tesseract and
// its languages are files the application ships (scripts/ship-ocr.ts): nothing is downloaded, and no
// picture leaves the host.

import type { ServerContext, ShippedFiles } from "@statewalker/core.sdk";
import { type Frame, framesOf } from "./frames.js";
import extractor, { id as extractorId } from "./generated/extractor.js";
import reader, { id as readerId } from "./generated/reader.js";
import type { Answer, Ask, Extract, Limits } from "./limits.js";
import type { Gray } from "./pixels.js";
import { turns } from "./turns.js";

export type Loader = NonNullable<ServerContext["loader"]>;
/** A Worker gave nothing. `none`: what it was given can't be read, or not in time; `ended`: it ended,
 * out of memory or with its host, which may be stopping; `busy`: its turn did not come. */
export type Failure = "none" | "ended" | "busy";

/** A loaded Worker as its host gives it; `dispose` (CellB) ends it at once, whatever it does. */
type Loaded = ReturnType<Loader["get"]> & { dispose?(): void; [Symbol.dispose]?(): void };
const ends = (worker: Loaded) => !!(worker.dispose ?? worker[Symbol.dispose]);
function end(worker: Loaded) {
  if (worker.dispose) worker.dispose();
  else worker[Symbol.dispose]?.();
}

const extracting = turns();
const recognizing = turns();
/** Files whose pictures are taken out at once in a process. */
const EXTRACTORS = 2;
/** How long one waits for a turn, and how long a turn may last beyond its Worker's time. */
const WAIT = 5 * 60_000;
const GRACE = 5_000;

/** Tells the Workers of this process, or of this isolate on Cloudflare, from those of others. */
let scope: string | undefined;

/** The Worker of `source` at `place`, loaded anew once it was ended. */
function load(
  loader: Loader,
  name: string,
  place: number,
  source: string,
  time: number,
  modules: Record<string, unknown> = {},
): Loaded {
  const code = {
    compatibilityDate: "2026-02-24",
    mainModule: "main.js",
    modules: { "main.js": source, ...modules },
    globalOutbound: null,
    limits: { cpuMs: time },
  };
  scope ??= crypto.randomUUID();
  return loader.get(`${name}:${scope}:${place}`, () => code as never) as Loaded;
}

/** What `its` gives, or `late` after `time` ms. It may fail later, unheard. */
async function within<T, L>(its: Promise<T>, time: number, late: L): Promise<T | L> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  its.catch(() => undefined);
  try {
    return await Promise.race([
      its,
      new Promise<L>((resolve) => {
        timer = setTimeout(() => resolve(late), time);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function ask(worker: Loaded, header: Extract | Ask, body: Uint8Array): Promise<Response> {
  return worker.getEntrypoint().fetch("http://ocr/", {
    method: "POST",
    headers: { "x-ask": JSON.stringify(header) },
    body: body as BodyInit,
  });
}

/** Gives `take` the pictures of a file, one after the other: the next is decoded once `take` is done
 * with the one before. It answers false when it wants no more. `ends`: whether the host can end a
 * Worker. Undefined when all went well. */
export async function extract(
  loader: Loader,
  file: Uint8Array,
  asked: Extract,
  limits: Limits,
  take: (frame: Frame, ends: boolean) => Promise<boolean>,
): Promise<Failure | undefined> {
  // while pictures are recognized too, with others in line before them, and the last page's to its end
  const longest = limits.share + 2 * limits.time + WAIT;
  const result = await extracting(
    EXTRACTORS,
    longest,
    async (place): Promise<Failure | "done"> => {
      const worker = load(loader, extractorId, place, extractor, limits.share + limits.time);
      let frames: ReturnType<typeof framesOf> | undefined;
      try {
        const response = await within(ask(worker, asked, file), limits.time, undefined);
        if (!response) return "none";
        if (!response.ok || !response.body) {
          const why = (await response.text()).slice(0, 300);
          console.warn(`org.statewalker.ocr: a file's pictures were not read: ${why}`);
          return "none";
        }
        frames = framesOf(response.body);
        for (;;) {
          const next = await within(frames.next(), limits.time, "late" as const);
          if (next === "late") return "none";
          if (!next || !(await take(next, ends(worker)))) return "done";
        }
      } catch {
        return "ended";
      } finally {
        void frames?.cancel();
        end(worker);
      }
    },
    WAIT,
  );
  return result === "done" ? undefined : (result ?? "busy");
}

async function shippedFile(shipped: ShippedFiles, name: string): Promise<Uint8Array> {
  const bytes = await shipped.read(name);
  if (!bytes) throw new Error(`The application ships no ${name} for text recognition`);
  return bytes;
}

/** The text of a picture, in the one of `languages` that fits. */
export async function recognize(
  { loader, shipped }: { loader: Loader; shipped: ShippedFiles },
  { width, height, data }: Gray,
  languages: string[],
  limits: Limits,
): Promise<Answer | Failure> {
  const answer = await recognizing(
    limits.lanes,
    limits.time + GRACE,
    async (place): Promise<Answer | Failure> => {
      // before the Worker's time starts, and its failures are not the picture's
      const models = await Promise.all(
        languages.map((l) => shippedFile(shipped, `${l}.traineddata`)),
      );
      const wasm = await shippedFile(shipped, "tesseract-core.wasm");
      const body = new Uint8Array(models.reduce((sum, m) => sum + m.length, data.length));
      let at = 0;
      for (const part of [data, ...models]) {
        body.set(part, at);
        at += part.length;
      }
      const header: Ask = {
        width,
        height,
        languages: languages.map((name, i) => [name, models[i]?.length ?? 0]),
      };
      const worker = load(loader, readerId, place, reader, limits.time, {
        "tesseract-core.wasm": { wasm },
      });
      try {
        const read = async (): Promise<Answer | "none"> => {
          const response = await ask(worker, header, body);
          const text = await response.text();
          if (response.ok) return JSON.parse(text);
          console.warn(`org.statewalker.ocr: a picture was not read: ${text.slice(0, 300)}`);
          return "none";
        };
        return await within(read(), limits.time, "none" as const);
      } catch {
        return "ended";
      } finally {
        end(worker);
      }
    },
    WAIT,
  );
  return answer ?? "busy";
}
