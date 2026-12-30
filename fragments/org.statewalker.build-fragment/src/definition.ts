// What only running a definition says (its commands, what it requires, its admin commands and those
// open to agents): the built runtime half is imported in a Worker of its own, which the host's
// Worker Loader loads (`bindings: { loader: true }`) with no bindings and no network, beside the
// platform's modules. It reaches nothing of this host or of the project; what it answers goes in
// the manifest of its own archive. A host without a loader (plain Node) runs no definition.

import type { ServerContext } from "@statewalker/core.sdk";
import { type FragmentFacts, hash16 } from "@statewalker/core.sdk/archive";
import platform from "./generated/platform.js";

type Loader = NonNullable<ServerContext["loader"]>;

const MAIN = `import { definitionFacts } from "@statewalker/core.sdk/archive";
export default {
  async fetch() {
    try {
      const { default: definition } = await import("./runtime.js");
      if (!definition?.id) throw new Error("src/index.ts exports no fragment definition");
      return Response.json({ facts: definitionFacts(definition) });
    } catch (e) {
      return Response.json({ error: String(e?.message ?? e) });
    }
  },
};`;

/** How long a definition may take to run. */
const TIME = 10_000;

/** The definitions that run now, by their code: two builds of the same one share its Worker. */
const running = new Map<string, Promise<FragmentFacts>>();

/** What the definition in the built runtime half `code` says of itself. Throws when it does not
 * run. */
export function runDefinition(loader: Loader, code: string): Promise<FragmentFacts> {
  let facts = running.get(code);
  if (!facts) {
    facts = run(loader, code).finally(() => running.delete(code));
    running.set(code, facts);
  }
  return facts;
}

/** Runs it in a Worker that ends with it, where the host can end one (CellB). workerd can't, nor
 * stop a loop: there, a definition that never yields blocks the process. */
async function run(loader: Loader, code: string): Promise<FragmentFacts> {
  // not `definition@…`: a tab's host would take it for an installed fragment's own code, and not
  // isolate it (core.host.browser isPlatformCode)
  const worker = loader.get(`definition:${await hash16(code)}`, () => ({
    compatibilityDate: "2026-02-24",
    compatibilityFlags: ["nodejs_compat"],
    mainModule: "main.js",
    modules: { ...platform.modules, "runtime.js": code, "main.js": MAIN },
    globalOutbound: null,
    limits: { cpuMs: TIME },
  }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`it did not end in ${TIME / 1000} s`)), TIME);
  });
  try {
    const answered = worker
      .getEntrypoint()
      .fetch("http://definition/")
      .then((response) => response.json() as Promise<{ facts?: FragmentFacts; error?: string }>);
    const { facts, error } = await Promise.race([answered, late]);
    if (!facts) throw new Error(error ?? "it gave nothing");
    return facts;
  } finally {
    clearTimeout(timer);
    worker.dispose?.();
  }
}
