// A Worker Loader for the tests' in-process host, which has none: each Worker is a thread whose
// modules are the ones it is given, by their names. The hosts' own loaders run it in
// apps/code-studio's `tests/installs.test.ts`.

import { Worker } from "node:worker_threads";
import type { ServerContext } from "@statewalker/core.sdk";

type Loader = NonNullable<ServerContext["loader"]>;

const RUN = `
const { registerHooks } = require("node:module");
const { parentPort, workerData: { modules, main } } = require("node:worker_threads");
const AT = "map:/";
registerHooks({
  resolve(specifier, context, next) {
    const name = /^[.]/.test(specifier) && context.parentURL?.startsWith(AT)
      ? new URL(specifier, context.parentURL.replace(AT, "file:///")).pathname.slice(1)
      : specifier;
    return name in modules ? { url: AT + name, format: "module", shortCircuit: true } : next(specifier, context);
  },
  load(url, context, next) {
    if (!url.startsWith(AT)) return next(url, context);
    const module = modules[url.slice(AT.length)];
    return { format: "module", source: module.js ?? module, shortCircuit: true };
  },
});
import(main).then(({ default: worker }) => worker.fetch(new Request("http://worker/")))
  .then((response) => response.text())
  .then((text) => parentPort.postMessage(text));`;

/** The loader, and the modules' names of each Worker it loaded, in order. */
export function threads() {
  const loaded: string[] = [];
  const get = (name: string, code: () => { mainModule: string; modules: object }) => ({
    getEntrypoint: () => ({
      async fetch() {
        const { mainModule: main, modules } = await code();
        loaded.push(name);
        const thread = new Worker(RUN, { eval: true, workerData: { modules, main } });
        try {
          return await new Promise<Response>((resolve, reject) => {
            thread.on("message", (text: string) => resolve(new Response(text)));
            thread.on("error", reject);
          });
        } finally {
          await thread.terminate();
        }
      },
    }),
  });
  return { loader: { get } as unknown as Loader, loaded };
}
