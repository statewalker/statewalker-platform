// A Worker Loader for the tests' in-process host, which has none: each Worker is a thread, ended by
// `dispose`, as CellB's is on Node. Its WebAssembly module is compiled here and handed over, as the
// hosts give a loaded Worker the compiled module. The hosts' own loaders run it in
// org.statewalker.pdf's tests/hosts/.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import type { WorkerLoader } from "@statewalker/core.sdk";

const RUN = `
const { parentPort, workerData } = require("node:worker_threads");
globalThis.__wasm = workerData.wasm;
// a Worker compiles no WebAssembly from bytes
WebAssembly.compile = async () => { throw new Error("no compiling from bytes"); };
const its = import(workerData.main);
let reader;
parentPort.on("message", async (message) => {
  try {
    if (message === "pull") {
      const { done, value } = await reader.read();
      parentPort.postMessage(done ? { done } : { value });
      return;
    }
    const { url, method, headers, body } = message;
    const response = await (await its).default.fetch(new Request(url, { method, headers, body }));
    reader = response.body.getReader();
    parentPort.postMessage({ status: response.status });
  } catch (e) { parentPort.postMessage({ error: String(e) }); }
});`;

/** What a Worker was asked: one that takes pictures out, `pages`; one that recognizes, the rest. */
export interface Asked {
  pages?: number[];
  width: number;
  languages: [string, number][];
}
/** The Workers that run, of every loader, by the name they were loaded by, as one CellB keeps them. */
const started = new Map<string, Set<Worker>>();

/** The loader, and how many Workers that recognize it started and still run. `never`: one that
 * recognizes gives no answer; `ends`: it ends. `disposes: false`: a host that can't end one, as
 * workerd; `blocks`: how long one that recognizes also holds up the server's own thread. */
export function threads({
  never = () => false,
  ends = () => false,
  disposes = true,
  blocks = 0,
}: {
  disposes?: boolean;
  blocks?: number;
  never?: (ask: Asked) => boolean;
  ends?: (ask: Asked) => boolean;
} = {}) {
  const running = new Set<Worker>();
  let [now, most] = [0, 0];
  const asked: Asked[] = [];
  const loader: WorkerLoader = {
    get(id, code) {
      const mine = started.get(id) ?? new Set();
      started.set(id, mine);
      return {
        getEntrypoint: () => ({
          async fetch(input, init) {
            const { mainModule, modules } = await code();
            const dir = mkdtempSync(join(tmpdir(), "ocr-worker-"));
            let wasm: WebAssembly.Module | undefined;
            for (const [name, module] of Object.entries(modules)) {
              if (typeof module === "string") {
                const source = module.replace(
                  /import (\w+) from\s*"\.\/tesseract-core\.wasm"/,
                  "const $1 = globalThis.__wasm",
                );
                writeFileSync(join(dir, name.replace(/\.js$/, ".mjs")), source);
              } else wasm = await WebAssembly.compile((module as { wasm: BufferSource }).wasm);
            }
            const main = pathToFileURL(join(dir, mainModule.replace(/\.js$/, ".mjs"))).href;
            const its = new Worker(RUN, { eval: true, workerData: { main, wasm } });
            // each thing said listens until the end
            its.setMaxListeners(0);
            mine.add(its);
            running.add(its);
            const headers = init?.headers as Record<string, string> | undefined;
            const ask = JSON.parse(headers?.["x-ask"] ?? "{}") as Asked;
            const recognizes = !ask.pages;
            if (recognizes) {
              asked.push(ask);
              most = Math.max(most, ++now);
              const until = Date.now() + blocks;
              while (Date.now() < until);
            }
            its.once("exit", () => {
              running.delete(its);
              if (recognizes) now--;
            });
            const ended = recognizes && ends(ask);
            const hangs = recognizes && never(ask);
            type Said = { status: number; done?: true; value: Uint8Array; error?: string };
            const said = (message: unknown) =>
              new Promise<Said>((resolve, reject) => {
                its.once("message", (m: Said) =>
                  m.error ? reject(new Error(m.error)) : resolve(m),
                );
                its.once("error", reject);
                its.once("exit", () => reject(new Error("The Worker ended")));
                if (ended) void its.terminate();
                else if (!hangs) its.postMessage(message);
              });
            const { status } = await said({ url: String(input), ...init });
            const body = new ReadableStream<Uint8Array>(
              {
                async pull(controller) {
                  const { done, value } = await said("pull");
                  if (done) {
                    controller.close();
                    if (!disposes) void its.terminate();
                  } else controller.enqueue(value);
                },
              },
              { highWaterMark: 0 },
            );
            return new Response(body, { status });
          },
        }),
        // for all who loaded it by this name, whoever ends it
        ...(disposes && {
          dispose: () => {
            for (const its of mine) void its.terminate();
            mine.clear();
          },
        }),
      };
    },
  };
  return { loader, running, asked, most: () => most };
}
