// The fragment's server part, the package's `./server` entry: has a Worker of its own work on one
// picture (org.statewalker.pdf-tools' run-in.ts).

import { defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import type { LentFile } from "@statewalker/fragment.ocr/ranges";
import { runIn, unpacked } from "@statewalker/fragment.pdf-tools/tools-server";

import { jpegDecoder, jpegEncoder, webpDecoder, webpEncoder } from "./generated/codec.js";

import code, { id } from "./generated/worker.js";

import type { Job, Reason } from "./job.js";
import type { PictureWorkApi } from "./tokens.js";

const wasm = () => ({
  "jpeg-decoder.wasm": unpacked(jpegDecoder),
  "jpeg-encoder.wasm": unpacked(jpegEncoder),
  "webp-decoder.wasm": unpacked(webpDecoder),
  "webp-encoder.wasm": unpacked(webpEncoder),
});

const methods = {
  run: (context: ServerContext, file: LentFile, job: Job) =>
    runIn<Job["task"], Job["limits"], Reason>(context, file, job, { id, source: code, wasm }),
} satisfies ServerOf<PictureWorkApi>;

export const server = defineServer(methods);
