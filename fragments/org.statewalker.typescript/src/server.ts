// The TypeScript fragment's server part (its instance), the package's `./server` entry: the
// language service itself, with TypeScript, over the files the runtime half gives it. It reads no
// file and knows no caller: a program holds what one caller sees of one project, and nothing of it
// is stored. When the instance sleeps, or the program is dropped for another, the runtime half
// sends the files again.

import { defineServer, failed, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { ANSWERS, type TypeScriptWorkApi } from "./halves.js";
import { hostLibs, loadLibs, typeScriptLibs } from "./libs.js";
import { hideNode } from "./not-node.js";
import type { TypeScriptProject } from "./service.js";

/** TypeScript itself (9 MB of JavaScript): evaluated on the first request, never at start, and
 * told it is not on Node while it evaluates (./not-node.ts). */
let loading: Promise<typeof import("./service.js")> | undefined;
const typescript = () => {
  if (!loading) {
    const restore = hideNode();
    loading = import("./service.js").finally(restore);
    loading.catch(() => {
      loading = undefined;
    });
  }
  return loading;
};

/** Programs kept per instance (one per caller and project). */
export const KEEP = 8;

/** How long a program whose files are still arriving waits for the rest, in ms: it is not dropped
 * for another meanwhile. */
const ARRIVAL = 60_000;

interface Program {
  /** When the last of its files came, while more follow. */
  arriving?: number;
  revision: number;
  files: Map<string, string>;
  /** The service, and the project's tsconfig.json whose libraries it has. */
  service?: { tsconfig: string | undefined; made: Promise<TypeScriptProject> };
}

/** Each instance's programs, the most recently used last. */
const instances = new WeakMap<ServerContext["storage"], Map<string, Program>>();

/** A service with the libraries the project's options name, beyond those every service starts
 * from; undefined on a host that gave none. */
function serviceFor(tsconfig: string | undefined): Promise<TypeScriptProject> | undefined {
  const base = hostLibs();
  const loader = typeScriptLibs();
  if (!base || !loader) return undefined;
  return (async () => {
    const [libs, service] = await Promise.all([base, typescript()]);
    // the libraries the options name, else the target's default (`libsOf`), beyond those loaded
    const wanted = service.libsOf(service.compilerOptionsOf(tsconfig)).filter((l) => !libs.has(l));
    const more = wanted.length ? await loadLibs(loader, wanted) : [];
    return service.createTypeScriptProject(new Map([...libs, ...more]));
  })();
}

const methods = {
  async work({ storage }, id, { since, put, removed }, question) {
    const programs = instances.get(storage) ?? new Map<string, Program>();
    instances.set(storage, programs);
    const program: Program | undefined =
      since === 0 ? { revision: 0, files: new Map() } : programs.get(id);
    if (program?.revision !== since) return { behind: true };
    program.revision++;
    for (const path of removed) program.files.delete(path);
    for (const [path, text] of put) program.files.set(path, text);
    program.arriving = question ? undefined : Date.now();
    programs.delete(id);
    programs.set(id, program);
    const abandoned = Date.now() - ARRIVAL;
    for (const [old, { arriving }] of programs)
      if (arriving !== undefined && arriving < abandoned) programs.delete(old);
    // of those whole, the oldest go first
    const whole = [...programs].filter(([, { arriving }]) => arriving === undefined);
    for (const [old] of whole.slice(0, -KEEP)) programs.delete(old);
    if (!question) return {};

    const { name, args, text } = question;
    if (!ANSWERS.includes(name)) throw new Error(`Not a question: ${name}`);
    const tsconfig = program.files.get("tsconfig.json");
    if (!program.service || program.service.tsconfig !== tsconfig) {
      const made = serviceFor(tsconfig);
      if (!made) return failed("no-libs", {});
      const service = { tsconfig, made };
      program.service = service;
      made.catch(() => {
        if (program.service === service) program.service = undefined;
      });
    }
    const service = await program.service.made;
    // what follows waits for nothing: no other question comes between
    service.setFiles(program.files);
    if (text !== undefined) service.setFile(args[0], text);
    return { answer: service[name](args[0], args[1] ?? 0) };
  },
} satisfies ServerOf<TypeScriptWorkApi>;

export const server = defineServer(methods);
