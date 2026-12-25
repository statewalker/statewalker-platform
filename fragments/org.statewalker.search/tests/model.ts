// A model small enough to read (statewalker/statewalker-root#1088): each word stands for one thing,
// and words for the same thing have the same vector. In the format an application ships.

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { convertModel } from "@statewalker/indexer-model2vec/convert";
import { ID } from "../src/api.js";

/** Words of one line mean the same. */
const THINGS = [
  ["car", "automobile", "auto"],
  ["doctor", "physician", "arzt"],
  ["money", "salary", "gehalt"],
  ["garden", "flowers"],
];

export async function modelFiles(revision = "r1"): Promise<Map<string, Uint8Array>> {
  const words = THINGS.flatMap((thing, i) => thing.map((word) => ({ word, i })));
  const vocab = Object.fromEntries(["[UNK]", ...words.map((w) => w.word)].map((w, i) => [w, i]));
  const values = [0, ...words.map((w) => w.i)].flatMap((thing, row) =>
    THINGS.map((_, i) => (row > 0 && i === thing ? 1 : 0)),
  );
  const rows = words.length + 1;
  const header = new TextEncoder().encode(
    JSON.stringify({
      embeddings: {
        dtype: "F32",
        shape: [rows, THINGS.length],
        data_offsets: [0, values.length * 4],
      },
    }),
  );
  const safetensors = new Uint8Array(8 + header.length + values.length * 4);
  const view = new DataView(safetensors.buffer);
  view.setBigUint64(0, BigInt(header.length), true);
  safetensors.set(header, 8);
  for (const [i, v] of values.entries()) view.setFloat32(8 + header.length + i * 4, v, true);
  const { files } = await convertModel(
    {
      name: "things",
      revision,
      config: { normalize: true, max_length: 512 },
      tokenizer: {
        added_tokens: [],
        normalizer: {
          type: "BertNormalizer",
          clean_text: true,
          handle_chinese_chars: true,
          strip_accents: null,
          lowercase: true,
        },
        pre_tokenizer: { type: "BertPreTokenizer" },
        model: {
          type: "WordPiece",
          vocab,
          unk_token: "[UNK]",
          continuing_subword_prefix: "##",
          max_input_chars_per_word: 100,
        },
      },
      safetensors,
    },
    { maxFileBytes: 64 },
  );
  return files;
}

/** Writes the model into `shipped`, an application's folder of shipped files (a new one). */
export async function shipModel(
  revision?: string,
  shipped = mkdtempSync(join(tmpdir(), "search-shipped-")),
): Promise<string> {
  const folder = join(shipped, ID, "model");
  mkdirSync(folder, { recursive: true });
  for (const [file, bytes] of await modelFiles(revision)) writeFileSync(join(folder, file), bytes);
  return shipped;
}
