// A Worker Loader for the tests' in-process host, which has none: each Worker is a thread, ended by
// `dispose`, as CellB's is on Node. The hosts' own loaders run it in the applications' scenarios.

import { Worker } from "node:worker_threads";
import type { FileWorker } from "@statewalker/fragment.ocr/ranges-worker";

// calls the entrypoint's method; the functions it is given are called back on the server's side
const RUN = `
const { parentPort, workerData } = require("node:worker_threads");
const module = import("data:text/javascript;base64," + Buffer.from(workerData).toString("base64"));
const calls = new Map();
const back = (name) => (...args) => new Promise((resolve, reject) => {
  const id = calls.size;
  calls.set(id, { resolve, reject });
  parentPort.postMessage({ call: { id, name, args } });
});
parentPort.on("message", async ({ work, answer }) => {
  if (answer) {
    const { id, value, failed } = answer;
    return failed ? calls.get(id).reject(new Error(failed)) : calls.get(id).resolve(value);
  }
  const entrypoint = new (await module).default();
  await entrypoint.work(...work, back("get"), back("told"));
  parentPort.postMessage({ worked: true });
});`;

/** The loader, and how many of its Workers run. */
export function threads() {
  const running = new Set<Worker>();
  const loader = {
    get(_id: string, code: () => { mainModule: string; modules: Record<string, string> }) {
      let thread: Worker | undefined;
      const work: FileWorker["work"] = (ask, size, get, told) => {
        const { mainModule, modules } = code();
        const source = modules[mainModule]?.replace(
          /import\s*{\s*WorkerEntrypoint as (\w+)\s*}\s*from\s*"cloudflare:workers"/,
          "const $1 = class {}",
        );
        const its = new Worker(RUN, { eval: true, workerData: source });
        thread = its;
        running.add(its);
        its.once("exit", () => running.delete(its));
        return new Promise((resolve, reject) => {
          its.once("error", reject);
          its.once("exit", () => reject(new Error("The Worker ended")));
          its.on("message", async ({ call, worked }) => {
            if (worked) return resolve();
            const { id, name, args } = call;
            const host = { get, told } as Record<string, (...args: unknown[]) => Promise<unknown>>;
            const answer = await host[name]?.(...args).then(
              (value) => ({ id, value }),
              (e) => ({ id, failed: String(e) }),
            );
            its.postMessage({ answer });
          });
          its.postMessage({ work: [ask, size] });
        });
      };
      return { getEntrypoint: () => ({ work }), dispose: () => thread?.terminate() };
    },
  };
  return { loader: loader as never, running };
}
