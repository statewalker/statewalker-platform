// Whisper on ONNX Runtime, in the Worker that is given the model (speech-worker.ts): a piece of sound
// of up to half a minute in, phrases with their times out.

import * as ort from "onnxruntime-web/wasm";
import {
  BANDS,
  FRAMES,
  loops,
  nextToken,
  type Phrase,
  phrasesOf,
  pictured,
  TOKENS,
  wholeOf,
} from "./hearing.js";
import { LANGUAGES } from "./languages.js";
import { RATE } from "./sound.js";

/** The files of a model, as they are shipped. */
export interface Model {
  encoder(): Promise<Uint8Array>;
  decoder(): Promise<Uint8Array>;
  /** Its words: of each its token. */
  words: Record<string, number>;
}
export interface Heard {
  language: string;
  phrases: Phrase[];
}

/** Gives the memory back now: a host ends a Worker that holds too much before it is collected. */
export const drop = (bytes: ArrayBufferView) => void (bytes.buffer as ArrayBuffer).transfer(0);
const dropTensor = (its: ort.Tensor | undefined) => its && drop(its.data as Float32Array);

/** The most tokens of a piece: half of what the model can hold. */
const MOST = 224;
/** Less sure of its words than this, and surer of silence than that: nothing was said. */
const UNSURE = -1;
const SILENT = 0.6;

/** Tokens are written with a letter for each byte: those that can be seen stand for themselves. */
const letters = (() => {
  const of = new Map<string, number>();
  let n = 0;
  for (let b = 0; b < 256; b++) {
    const seen = (b >= 33 && b <= 126) || (b >= 161 && b <= 172) || b >= 174;
    of.set(String.fromCharCode(seen ? b : 256 + n++), b);
  }
  return of;
})();

export async function listener(wasm: WebAssembly.Module, model: Model) {
  // a Worker compiles nothing from bytes: the runtime is given to it compiled, and asks for it here
  const instantiate = async (_: unknown, imports: WebAssembly.Imports) => ({
    instance: new WebAssembly.Instance(wasm, imports),
    module: wasm,
  });
  Object.assign(WebAssembly, { instantiate });
  ort.env.wasm.wasmBinary = new Uint8Array(8);
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = "error";
  const options = { executionProviders: ["wasm"], graphOptimizationLevel: "all" } as const;
  const loaded = async (bytes: Uint8Array) => {
    const session = await ort.InferenceSession.create(bytes, options);
    // the runtime has its own copy
    drop(bytes);
    return session;
  };
  const encoding = await loaded(await model.encoder());
  const decoding = await loaded(await model.decoder());
  const past = decoding.inputNames.filter((name) => name.startsWith("past"));
  const byToken: string[] = [];
  for (const [word, token] of Object.entries(model.words)) byToken[token] = word;
  const bytesOf = (token: number) => [...(byToken[token] ?? "")].map((l) => letters.get(l) ?? 32);

  async function encoded(samples: Float32Array) {
    const picture = new ort.Tensor("float32", pictured(samples), [1, BANDS, FRAMES]);
    await others();
    const out = (await encoding.run({ input_features: picture })).last_hidden_state as ort.Tensor;
    // each of its heads has 64 numbers
    const heads = (out.dims[2] as number) / 64;
    return { out, heads };
  }

  /** A run of the decoder, which keeps what it knows of the tokens before. Answers the scores after the
   * first and the last of the tokens it is given. */
  function decoderFor({ out, heads }: Awaited<ReturnType<typeof encoded>>) {
    let known: Record<string, ort.Tensor> | undefined;
    const run = async (tokens: number[]) => {
      const empty = () => new ort.Tensor("float32", new Float32Array(0), [1, heads, 0, 64]);
      const result = await decoding.run({
        input_ids: new ort.Tensor("int64", BigInt64Array.from(tokens, BigInt), [1, tokens.length]),
        encoder_hidden_states: out,
        use_cache_branch: new ort.Tensor("bool", [!!known], [1]),
        ...(known ?? Object.fromEntries(past.map((name) => [name, empty()]))),
      });
      const first = !known;
      known ??= {};
      for (const name of past) {
        // what it knows of the sound is given once
        const its = result[name.replace("past_key_values", "present")];
        if (!its || (!first && name.includes("encoder"))) continue;
        dropTensor(known[name]);
        known[name] = its;
      }
      const logits = result.logits as ort.Tensor;
      const scores = [0, tokens.length - 1].map((at) => scoresOf(logits, at));
      dropTensor(logits);
      return scores as [Float32Array, Float32Array];
    };
    const end = () => {
      for (const its of Object.values(known ?? {})) dropTensor(its);
    };
    return { run, end };
  }
  /** The scores after token `at`, which may be changed. */
  const scoresOf = (logits: ort.Tensor, at: number) => {
    const size = logits.dims[2] as number;
    return (logits.data as Float32Array).slice(at * size, (at + 1) * size);
  };

  /** Hears half a minute; `left`: from this second on there was more than the model says at once. */
  async function hear(
    samples: Float32Array,
    language?: string,
  ): Promise<Heard & { left?: number }> {
    const sound = await encoded(samples);
    let its = language ? LANGUAGES.indexOf(language) : -1;
    if (its < 0) {
      const first = decoderFor(sound);
      const [scores] = await first.run([TOKENS.start]);
      first.end();
      its = 0;
      for (let i = 1; i < LANGUAGES.length; i++)
        if ((scores[TOKENS.firstLanguage + i] ?? 0) > (scores[TOKENS.firstLanguage + its] ?? 0))
          its = i;
    }
    const decoder = decoderFor(sound);
    const tokens: number[] = [];
    let sure = 0;
    let silent = 0;
    let given = [TOKENS.start, TOKENS.firstLanguage + its, TOKENS.transcribe];
    while (tokens.length < MOST) {
      await others();
      const [first, last] = await decoder.run(given);
      if (!tokens.length) silent = likely(first, TOKENS.silence);
      const next = nextToken(last, tokens);
      sure += next.sure;
      if (next.token === TOKENS.end) break;
      tokens.push(next.token);
      given = [next.token];
      const again = loops(tokens);
      if (again !== undefined) {
        tokens.length = again;
        break;
      }
    }
    const most = tokens.length >= MOST ? wholeOf(tokens) : undefined;
    decoder.end();
    dropTensor(sound.out);
    const found = LANGUAGES[its] as string;
    if (silent > SILENT && sure / (tokens.length + 1) < UNSURE)
      return { language: found, phrases: [] };
    const seconds = samples.length / RATE;
    if (most && most.from < seconds - 1)
      return {
        language: found,
        phrases: phrasesOf(most.tokens, bytesOf, seconds),
        left: most.from,
      };
    return { language: found, phrases: phrasesOf(tokens, bytesOf, seconds) };
  }

  return async (samples: Float32Array, language?: string): Promise<Heard> => {
    let { left, ...all } = await hear(samples, language);
    // a language whose words take many tokens, or somebody who speaks fast: the rest by itself
    for (let n = 0, from = left; from !== undefined && n < 6; n++) {
      const rest = await hear(samples.slice(Math.floor(from * RATE)), all.language);
      const at = from;
      const later = rest.phrases.map((p) => ({ ...p, start: p.start + at, end: p.end + at }));
      all = { ...all, phrases: [...all.phrases, ...later] };
      from = rest.left === undefined ? undefined : from + rest.left;
    }
    return all;
  };
}

/** How likely a token is by its scores, from 0 to 1. */
function likely(scores: Float32Array, token: number): number {
  let most = Number.NEGATIVE_INFINITY;
  for (const score of scores) if (score > most) most = score;
  let all = 0;
  for (const score of scores) all += Math.exp(score - most);
  return Math.exp((scores[token] ?? most) - most) / all;
}

/** Lets the rest of the server have its turn: all Workers of a workerd share one thread, and a piece
 * takes seconds. */
const others = () => new Promise((next) => setTimeout(next, 0));
