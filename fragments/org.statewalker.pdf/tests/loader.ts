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

interface Message {
  call: { id: number; name: string; args: unknown[] };
  worked?: true;
}

/** The loader, and those of its Workers that run. As CellB's, it keeps a Worker under its name until
 * that ends; each works on one file at a time. Nor does CellB's say that a Worker ended by itself:
 * its call goes on for ever. `tells`: this one does. */
export function threads({ tells = true } = {}) {
  const running = new Set<Worker>();
  const named = new Map<string, Worker>();
  const start = (
    id: string,
    code: () => { mainModule: string; modules: Record<string, string> },
  ) => {
    const { mainModule, modules } = code();
    const source = modules[mainModule]?.replace(
      /import\s*{\s*WorkerEntrypoint as (\w+)\s*}\s*from\s*"cloudflare:workers"/,
      "const $1 = class {}",
    );
    const its = new Worker(RUN, { eval: true, workerData: source });
    running.add(its);
    named.set(id, its);
    its.once("exit", () => {
      running.delete(its);
      if (named.get(id) === its) named.delete(id);
    });
    return its;
  };
  const loader = {
    get(id: string, code: () => { mainModule: string; modules: Record<string, string> }) {
      let thread: Worker | undefined;
      const work: FileWorker["work"] = (ask, size, get, told) => {
        const its = named.get(id) ?? start(id, code);
        thread = its;
        return new Promise((resolve, reject) => {
          const ended = () => tells && reject(new Error("The Worker ended"));
          const heard = async ({ call, worked }: Message) => {
            if (worked) {
              its.off("message", heard).off("error", reject).off("exit", ended);
              return resolve();
            }
            const { id, name, args } = call;
            const host = { get, told } as Record<string, (...args: unknown[]) => Promise<unknown>>;
            const answer = await host[name]?.(...args).then(
              (value) => ({ id, value }),
              (e) => ({ id, failed: String(e) }),
            );
            its.postMessage({ answer });
          };
          its.on("message", heard).once("error", reject).once("exit", ended);
          its.postMessage({ work: [ask, size] });
        });
      };
      const dispose = () => {
        if (thread && named.get(id) === thread) named.delete(id);
        void thread?.terminate();
      };
      return { getEntrypoint: () => ({ work }), dispose };
    },
  };
  return { loader: loader as never, running };
}
