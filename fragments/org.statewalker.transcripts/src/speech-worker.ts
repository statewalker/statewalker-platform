// The Worker that hears: it is given the model, then one piece of sound after the other, until there
// is none (workers.ts loads it from src/generated/speech.js, which scripts/build-workers.mjs makes of
// this file). It has no binding and no network.

import { WorkerEntrypoint } from "cloudflare:workers";
import type { Manifest, Part } from "./limits.js";
import wasm from "./ort.wasm";
import { drop, type Heard, listener } from "./whisper.js";

/** A piece as it is given to the Worker. */
export interface Given {
  samples: Uint8Array;
  language?: string;
}
/** What the Worker has: the host gives it the functions. */
export interface SpeechWorker {
  listen(
    model: Manifest,
    read: (file: string) => Promise<Uint8Array>,
    /** Takes what was heard of the piece before, and gives the next. */
    next: (heard: Heard | null) => Promise<Given | null>,
  ): Promise<void>;
}

async function whole(parts: Part[], read: (file: string) => Promise<Uint8Array>) {
  const all = new Uint8Array(parts.reduce((sum, { size }) => sum + size, 0));
  let at = 0;
  for (const { file, size } of parts) {
    const bytes = await read(file);
    if (bytes.length !== size) throw new Error(`${file} is not as it was shipped`);
    all.set(bytes, at);
    at += size;
    drop(bytes);
  }
  return all;
}

type Listener = Awaited<ReturnType<typeof listener>>;
/** The model as it is loaded: a host that can't end a Worker gives the same one again, where a second
 * model beside the first would take more memory than it has. */
let loaded: { name: string; hear: Promise<Listener> } | undefined;

async function load(model: Manifest, read: (file: string) => Promise<Uint8Array>) {
  const words = JSON.parse(new TextDecoder().decode(await read(model.words)));
  return listener(wasm, {
    encoder: () => whole(model.encoder, read),
    decoder: () => whole(model.decoder, read),
    words,
  });
}

export default class extends WorkerEntrypoint implements SpeechWorker {
  async listen(...[model, read, next]: Parameters<SpeechWorker["listen"]>): Promise<void> {
    if (loaded?.name !== model.model) loaded = { name: model.model, hear: load(model, read) };
    const its = loaded as { hear: Promise<Listener> };
    const hear = await its.hear.catch((e) => {
      if (loaded === its) loaded = undefined;
      throw e;
    });
    let heard: Heard | null = null;
    for (;;) {
      const piece = await next(heard);
      if (!piece) return;
      const { buffer, byteOffset, byteLength } = piece.samples.slice();
      heard = await hear(new Float32Array(buffer, byteOffset, byteLength / 4), piece.language);
    }
  }
}
