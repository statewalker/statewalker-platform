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
/** The letters embedded at once. What a text needs of the table is all in memory until it is
 * embedded, and a Worker has 128 MB: anyone who writes a note, or searches, chooses the text. */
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
  return openModel(
    {
      async read(file, range) {
        const bytes = await shipped.read(`${FOLDER}/${file}`, range);
        if (!bytes) throw new Error(`The model's file ${file} is missing`);
        return bytes;
      },
    },
    { cacheBytes: CACHE_BYTES },
  );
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

/** The letters of a part that is compared with a phrase: a few sentences. In a longer one, what is said
 * once is lost among the rest (measured on the contracts of CUAD). */
const PART = 400;

/** How close the closest part of `text` is to each of `phrases`; 0 where the model knows no word. */
export async function closestIn(
  model: Pick<EmbeddingModel, "embed">,
  phrases: readonly string[],
  text: string,
): Promise<number[]> {
  const wanted = await Promise.all(phrases.map((phrase) => embedText(model, phrase)));
  const best = phrases.map(() => 0);
  // each part begins within the one before: a sentence that is cut is whole in one of them
  for (let from = 0; from < text.length; from += PART * 0.75) {
    const vector = await model.embed(text.slice(from, from + PART));
    if (vector)
      for (const [i, one] of wanted.entries()) {
        const near = one?.reduce((sum, v, k) => sum + v * (vector[k] as number), 0) ?? 0;
        if (near > (best[i] as number)) best[i] = near;
      }
    if (from + PART >= text.length) break;
  }
  return best;
}

/** What each ranked list adds to a block's score at its rank (reciprocal rank fusion): two lists
 * whose scores can't be compared, words' BM25 and meaning's similarity, make one order. */
export const rankScore = (rank: number): number => 1 / (60 + rank);
