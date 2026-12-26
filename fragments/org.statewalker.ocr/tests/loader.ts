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
parentPort.on("message", async ({ url, method, headers, body }) => {
  try {
    const response = await (await its).default.fetch(new Request(url, { method, headers, body }));
    parentPort.postMessage({ status: response.status, text: await response.text() });
  } catch (e) { parentPort.postMessage({ status: 500, text: String(e) }); }
});`;

/** The Workers that run, of every loader: they have one name, as one CellB keeps them. */
const started = new Set<Worker>();

/** The loader, and how many Workers it started and still run. `never`: they give no answer;
 * `ends`: they end. */
export function threads({
  never = () => false,
  ends = () => false,
}: {
  never?: (ask: string) => boolean;
  ends?: (ask: string) => boolean;
} = {}) {
  const running = new Set<Worker>();
  let most = 0;
  const asked: { pages: number[]; languages: [string, number][] }[] = [];
  const loader: WorkerLoader = {
    get(_id, code) {
      return {
        getEntrypoint: () => ({
          async fetch(input, init) {
            const { mainModule, modules } = await code();
            const dir = mkdtempSync(join(tmpdir(), "ocr-reader-"));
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
            started.add(its);
            running.add(its);
            most = Math.max(most, running.size);
            its.once("exit", () => running.delete(its));
            const ask = (init?.headers as Record<string, string> | undefined)?.["x-ask"] ?? "";
            asked.push(JSON.parse(ask));
            return new Promise<Response>((resolve, reject) => {
              its.once("message", ({ status, text }) => resolve(new Response(text, { status })));
              its.once("error", reject);
              its.once("exit", () => reject(new Error("The Worker ended")));
              if (ends(ask)) void its.terminate();
              else if (!never(ask)) its.postMessage({ url: String(input), ...init });
            });
          },
        }),
        // for all who loaded it by this name, whoever ends it
        dispose: () => {
          for (const its of started) void its.terminate();
          started.clear();
        },
      };
    },
  };
  return { loader, running, asked, most: () => most };
}
