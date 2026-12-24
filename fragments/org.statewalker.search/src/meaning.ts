// Search by meaning (statewalker/statewalker-root#1088): the model that turns a text into a vector,
// read from the files the application ships for this fragment (`ctx.shipped`, its folder `model/`),
// so no language model and no outside service takes part. An application that ships none has search
// by words only. The model is a table of vectors, one for each piece of a word
// (@statewalker/indexer-model2vec): what a text needs of it is read, and little of it is kept.

import type { ShippedFiles } from "@statewalker/core.sdk";
import { type EmbeddingModel, openModel } from "@statewalker/indexer-model2vec";

/** Where the model is among the shipped files. */
const FOLDER = "model";
/** How much of the model's table an isolate keeps: all its instances share it. */
const CACHE_BYTES = 16 * 1024 * 1024;
/** How many parts of the table are read at once, and the letters embedded at once. What a text needs
 * is all in memory until it is embedded, a host may read a whole file for a part of it, and a
 * Worker has 128 MB: anyone who writes a note, or searches, chooses the text. */
const READS = 6;
const PIECE = 2000;

/** The least similarity (cosine) that counts as found. With both published models, in English,
 * German, Russian and Chinese (XQuAD), 95% of the texts that don't answer a question are under
 * 0.2, a word that the texts say nothing about reaches 0.2, and an answer is at 0.5 in the middle. */
export const MIN_SIMILARITY = 0.25;

const models = new WeakMap<ShippedFiles, Promise<EmbeddingModel | undefined>>();

/** The model the application ships, opened once; undefined when it ships none. */
export function modelOf(shipped: ShippedFiles | undefined): Promise<EmbeddingModel | undefined> {
  if (!shipped) return Promise.resolve(undefined);
  let model = models.get(shipped);
  if (!model) {
    model = open(shipped);
    models.set(shipped, model);
    // a failed read is tried again
    model.catch(() => models.delete(shipped));
  }
  return model;
}

async function open(shipped: ShippedFiles): Promise<EmbeddingModel | undefined> {
  if (!(await shipped.read(`${FOLDER}/manifest.json`))) return undefined;
  const read = few(READS, shipped.read);
  return openModel(
    {
      async read(file, range) {
        const bytes = await read(`${FOLDER}/${file}`, range);
        if (!bytes) throw new Error(`The model's file ${file} is missing`);
        return bytes;
      },
    },
    { cacheBytes: CACHE_BYTES },
  );
}

/** `call`, at most `most` at a time; the others wait their turn. */
function few<A extends unknown[], T>(most: number, call: (...args: A) => Promise<T>) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (...args: A): Promise<T> => {
    if (running >= most) await new Promise<void>((turn) => waiting.push(turn));
    else running++;
    try {
      return await call(...args);
    } finally {
      // its place goes to the next one waiting
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

/** Where to end the piece of `text` that starts at `from`: after a word, when it has some. */
function pieceEnd(text: string, from: number): number {
  const end = from + PIECE;
  if (end >= text.length) return text.length;
  const space = text.lastIndexOf(" ", end);
  return space > from + PIECE / 2 ? space : end;
}

/** The vector of `text`, whatever its length: the mean of its pieces', embedded one by one, each
 * for its share of the text. Undefined when the model knows no word of it. */
export async function embedText(
  model: Pick<EmbeddingModel, "embed">,
  text: string,
): Promise<Float32Array | undefined> {
  if (text.length <= PIECE) return model.embed(text);
  let sum: Float32Array | undefined;
  for (let from = 0; from < text.length; ) {
    const end = pieceEnd(text, from);
    const vector = await model.embed(text.slice(from, end));
    if (vector) {
      sum ??= new Float32Array(vector.length);
      for (const [i, v] of vector.entries()) sum[i] = (sum[i] as number) + v * (end - from);
    }
    from = end;
  }
  const length = Math.hypot(...(sum ?? []));
  return length ? sum?.map((v) => v / length) : undefined;
}

/** The vector of a query: of its first words, when it is as long as a page. */
export const embedQuery = (model: EmbeddingModel, query: string) =>
  model.embed(query.slice(0, pieceEnd(query, 0)));

/** What each ranked list adds to a block's score at its rank (reciprocal rank fusion): two lists
 * whose scores can't be compared, words' BM25 and meaning's similarity, make one order. */
export const rankScore = (rank: number): number => 1 / (60 + rank);
