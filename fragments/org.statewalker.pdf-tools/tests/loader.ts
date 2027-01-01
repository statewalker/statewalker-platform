// A Worker Loader for the tests' in-process host, which has none: each Worker is a thread, ended by
// `dispose`, as CellB's is on Node. The hosts' own loaders run it in the kitchen sink.

import { Worker } from "node:worker_threads";

// calls the entrypoint's method; the functions it is given are called back on the server's side
const RUN = `
const { parentPort, workerData } = require("node:worker_threads");
globalThis.__wasm = workerData.wasm;
// a Worker compiles no WebAssembly from bytes
WebAssembly.compile = async () => { throw new Error("no compiling from bytes"); };
const module = import("data:text/javascript;base64," + Buffer.from(workerData.source).toString("base64"));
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

type Code = { mainModule: string; modules: Record<string, string | { wasm: Uint8Array }> };
type Back = Record<string, (...args: unknown[]) => Promise<unknown>>;
interface Message {
  call: { id: number; name: string; args: unknown[] };
  worked?: true;
}

/** The loader, and those of its Workers that run. */
export function threads() {
  const running = new Set<Worker>();
  const loader = {
    get(_id: string, code: () => Code) {
      const { mainModule, modules } = code();
      const source = String(modules[mainModule])
        .replace(
          /import\s*{\s*WorkerEntrypoint as (\w+)\s*}\s*from\s*"cloudflare:workers"/,
          "const $1 = class {}",
        )
        .replace(/import (\w+) from\s*"\.\/([\w-]+\.wasm)"/g, 'const $1 = globalThis.__wasm["$2"]');
      const wasm = Object.fromEntries(
        Object.entries(modules).flatMap(([name, its]) =>
          typeof its === "string"
            ? []
            : [[name, new WebAssembly.Module(its.wasm as Uint8Array<ArrayBuffer>)]],
        ),
      );
      const its = new Worker(RUN, { eval: true, workerData: { source, wasm } });
      running.add(its);
      its.once("exit", () => running.delete(its));
      const work = (ask: unknown, size: number, get: Back[string], told: Back[string]) =>
        new Promise<void>((resolve, reject) => {
          its.on("message", async ({ call, worked }: Message) => {
            if (worked) return resolve();
            const { id, name, args } = call;
            const answer = await ({ get, told } as Back)[name]?.(...args).then(
              (value) => ({ id, value }),
              (e) => ({ id, failed: String(e) }),
            );
            its.postMessage({ answer });
          });
          its.once("error", reject).once("exit", () => reject(new Error("The Worker ended")));
          its.postMessage({ work: [ask, size] });
        });
      return { getEntrypoint: () => ({ work }), dispose: () => void its.terminate() };
    },
  };
  return { loader: loader as never, running };
}
