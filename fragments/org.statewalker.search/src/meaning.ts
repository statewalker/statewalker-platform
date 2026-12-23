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

/** What each ranked list adds to a block's score at its rank (reciprocal rank fusion): two lists
 * whose scores can't be compared, words' BM25 and meaning's similarity, make one order. */
export const rankScore = (rank: number): number => 1 / (60 + rank);
