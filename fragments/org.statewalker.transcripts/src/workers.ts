// The two Workers as the server part runs them, on the host's Worker Loader (`bindings: { loader:
// "own" }`): neither the decoders nor the model can be interrupted, and a recording is not trusted. Our
// own model is among the files the application ships (scripts/ship-speech.ts): nothing is downloaded, and
// no recording leaves the host.

import type { ServerContext, ShippedFiles } from "@statewalker/core.sdk";
import { converse, type LentFile, turns, within } from "@statewalker/fragment.ocr/ranges";
import type { Cursor } from "./containers/track.js";
import sound, { id as soundId } from "./generated/sound.js";
import speech, { id as speechId } from "./generated/speech.js";
import type { Limits, Manifest, SoundHead } from "./limits.js";
import type { Given, SpeechWorker } from "./speech-worker.js";
import type { Heard } from "./whisper.js";

export type Loader = NonNullable<ServerContext["loader"]>;

/** A loaded Worker as its host gives it; `dispose` (CellB) ends it at once, whatever it does. */
type Loaded = ReturnType<Loader["get"]> & { dispose?(): void; [Symbol.dispose]?(): void };
export const ends = (worker: Loaded) => !!(worker.dispose ?? worker[Symbol.dispose]);
function end(worker: Loaded) {
  if (worker.dispose) worker.dispose();
  else worker[Symbol.dispose]?.();
}

/** Tells the Workers of this process, or of this isolate on Cloudflare, from those of others. */
let scope: string | undefined;
function load(loader: Loader, name: string, source: string, time: number, modules = {}): Loaded {
  const code = {
    compatibilityDate: "2026-02-24",
    mainModule: "main.js",
    modules: { "main.js": source, ...modules },
    globalOutbound: null,
    limits: { cpuMs: time },
  };
  scope ??= crypto.randomUUID();
  return loader.get(`${name}:${scope}`, () => code as never) as Loaded;
}

/** A model takes 600 MB or more and a processor: one recording is heard at a time in a process. */
const hearing = turns();
/** How long one waits for its turn: the job asks again. */
const WAIT = 20_000;
/** `work`, when nothing else is heard; undefined when its turn did not come. */
export const inTurn = <T>(limits: Limits, work: () => Promise<T>) =>
  hearing(1, limits.share + 2 * (limits.sound + limits.speech), work, WAIT);

/** The recordings being heard for a person, and until when the next part of one is awaited. */
let people = 0;
let awaited = 0;
/** Between two parts a job takes a moment. */
const MOMENT = 3000;
export async function forPerson<T>(work: () => Promise<T>): Promise<T> {
  people++;
  try {
    return await work();
  } finally {
    people--;
    awaited = Date.now() + MOMENT;
  }
}
/** Whether a person waits for a recording: what waits for the search is heard after it. */
export const personWaits = () => people > 0 || Date.now() < awaited;
/** Waits while a person does, for some time: false when one still does. */
export async function afterPeople(): Promise<boolean> {
  const end = Date.now() + WAIT;
  while (personWaits() && Date.now() < end) await new Promise((next) => setTimeout(next, 250));
  return !personWaits();
}

/** Gives `take` the pieces of the recording's sound until it answers false. "late": its Worker said
 * nothing in all its time. Throws `StorageFailed`. */
export async function sounds(
  { loader, ask }: { loader: Loader; ask: ServerContext["ask"] },
  file: LentFile,
  from: Cursor | undefined,
  limits: Limits,
  take: (head: SoundHead, samples: Uint8Array) => Promise<boolean>,
): Promise<"done" | "late"> {
  const worker = load(loader, soundId, sound, limits.share + limits.sound);
  const asked = from ? { from } : {};
  try {
    return await converse({ ask }, worker.getEntrypoint(), asked, file, limits.sound, take);
  } finally {
    end(worker);
  }
}

async function shippedFile(shipped: ShippedFiles, name: string): Promise<Uint8Array> {
  const bytes = await shipped.read(name);
  if (!bytes) throw new Error(`The application ships no ${name} to hear speech with`);
  return bytes;
}

/** The Worker with the model in it, for some pieces. */
export async function ear(
  { loader, shipped }: { loader: Loader; shipped: ShippedFiles },
  model: Manifest,
  limits: Limits,
) {
  const wasm = await shippedFile(shipped, model.runtime);
  const worker = load(loader, `${speechId}:${model.model}`, speech, limits.share + limits.speech, {
    "ort.wasm": { wasm },
  });
  let give: (piece: Given | null) => void = () => {};
  let told: (heard: Heard) => void = () => {};
  let failed: (why: unknown) => void = () => {};
  /** The Worker asks for a piece with what it heard of the one before. */
  const next = (heard: Heard | null) => {
    const piece = new Promise<Given | null>((resolve) => {
      give = resolve;
    });
    if (heard) told(heard);
    else ready();
    return piece;
  };
  let ready: () => void = () => {};
  const whenReady = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const ended = (worker.getEntrypoint() as unknown as SpeechWorker)
    .listen(model, (file) => shippedFile(shipped, file), next)
    .then(
      () => new Error("The Worker that hears ended"),
      (e) => e as unknown,
    );
  const over = ended.then((why) => {
    failed(why);
    throw why;
  });
  over.catch(() => undefined);
  return {
    ends: ends(worker),
    /** What was said in the piece. Throws when the Worker ended, or took too long. */
    async hear(samples: Uint8Array, language: string | undefined): Promise<Heard> {
      const its = (async () => {
        await Promise.race([whenReady, over]);
        return new Promise<Heard>((resolve, reject) => {
          told = resolve;
          failed = reject;
          give({ samples, ...(language ? { language } : {}) });
        });
      })();
      const heard = await within(its, limits.speech, undefined);
      if (!heard) throw new Error("The Worker that hears gave no answer");
      return heard;
    },
    close() {
      // a host that can't end it: it ends by itself
      give(null);
      end(worker);
    },
  };
}
