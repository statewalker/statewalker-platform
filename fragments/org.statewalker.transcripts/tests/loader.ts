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
parentPort.on("message", async ({ method, args, answer }) => {
  if (answer) {
    const { id, value, failed } = answer;
    return failed ? calls.get(id).reject(new Error(failed)) : calls.get(id).resolve(value);
  }
  try {
    const entrypoint = new (await module).default();
    const given = args.map((its) => (its?.back ? back(its.back) : its));
    await entrypoint[method](...given);
    parentPort.postMessage({ worked: true });
  } catch (e) { parentPort.postMessage({ error: String(e?.stack ?? e) }); }
});`;

type Code = { mainModule: string; modules: Record<string, string | { wasm: Uint8Array }> };
type Called = (...args: unknown[]) => Promise<unknown>;
interface Message {
  call: { id: number; name: string; args: unknown[] };
  worked?: true;
  error?: string;
}

/** The loader, those of its Workers that run, and how many it started. `dies`: the n-th call of a
 * function by the Worker that hears ends it. */
export function threads({ dies = () => false as boolean } = {}) {
  const running = new Set<Worker>();
  const loader = {
    get(_id: string, code: () => Code) {
      const { mainModule, modules } = code();
      // as on workerd, where a Worker that asks for Node doesn't start
      if (/\b(from|import)\s*"node:/.test(String(modules[mainModule])))
        throw new Error("The Worker asks for Node");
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
      /** As the hosts call a method of the entrypoint, with functions among its arguments. */
      const calls =
        (method: string) =>
        (...args: unknown[]) =>
          new Promise<void>((resolve, reject) => {
            const given = args.map((arg, i) =>
              typeof arg === "function" ? { back: `${i}` } : arg,
            );
            its.on("message", async ({ call, worked, error }: Message) => {
              if (error) return reject(new Error(error));
              if (worked) return resolve();
              if (method === "listen" && dies()) return void its.terminate();
              const { id, name } = call;
              const answer = await (args[Number(name)] as Called)(...call.args).then(
                (value) => ({ id, value }),
                (e) => ({ id, failed: String(e) }),
              );
              its.postMessage({ answer });
            });
            its.once("error", reject).once("exit", () => reject(new Error("The Worker ended")));
            its.postMessage({ method, args: given });
          });
      const entrypoint = { work: calls("work"), listen: calls("listen") };
      return { getEntrypoint: () => entrypoint, dispose: () => void its.terminate() };
    },
  };
  return { loader: loader as never, running };
}
