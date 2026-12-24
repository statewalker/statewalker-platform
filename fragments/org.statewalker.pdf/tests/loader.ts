// A Worker Loader for the tests' in-process host, which has none: each Worker is a thread, ended by
// `dispose`, as CellB's is on Node. The hosts' own loaders run it in the applications' scenarios.

import { Worker } from "node:worker_threads";
import type { WorkerLoader } from "@statewalker/core.sdk";

const RUN = `
const { parentPort, workerData } = require("node:worker_threads");
const module = import("data:text/javascript;base64," + Buffer.from(workerData).toString("base64"));
parentPort.on("message", async ({ url, method, headers, body }) => {
  const response = await (await module).default.fetch(new Request(url, { method, headers, body }));
  parentPort.postMessage({ status: response.status, text: await response.text() });
});`;

/** The loader, and how many of its Workers run. */
export function threads() {
  const running = new Set<Worker>();
  const loader: WorkerLoader = {
    get(_id, code) {
      let thread: Worker | undefined;
      return {
        getEntrypoint: () => ({
          async fetch(input, init) {
            const { mainModule, modules } = await code();
            const its = new Worker(RUN, { eval: true, workerData: modules[mainModule] });
            thread = its;
            running.add(its);
            its.once("exit", () => running.delete(its));
            return new Promise<Response>((resolve, reject) => {
              its.once("message", ({ status, text }) => resolve(new Response(text, { status })));
              its.once("error", reject);
              its.once("exit", () => reject(new Error("The Worker ended")));
              its.postMessage({ url: String(input), ...init });
            });
          },
        }),
        dispose: () => thread?.terminate(),
      };
    },
  };
  return { loader, running };
}
