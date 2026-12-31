// The TypeScript fragment's server part (its instance), the package's `./server` entry: the
// language service itself, with TypeScript, over the files the runtime half gives it. It reads no
// file and knows no caller: a program holds what one caller sees of one project, and nothing of it
// is stored. When the instance sleeps, or the program is dropped for another, the runtime half
// sends the files again.

import { defineServer, failed, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { ANSWERS, type TypeScriptWorkApi } from "./halves.js";
import { hostLibs, loadLibs, typeScriptLibs } from "./libs.js";
import { hideNode } from "./not-node.js";
import { type Package, packageStore } from "./packages.js";
import type { TypeScriptProject } from "./service.js";
import { type Asked, typesOf } from "./specifiers.js";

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

/** The most characters of packages' declarations in one program, those of the project's
 * node_modules too. */
const MAX_PACKAGES = 16_000_000;

/** How long a program whose files are still arriving waits for the rest, in ms: it is not dropped
 * for another meanwhile. */
const ARRIVAL = 60_000;

/** A package.json of the project, not of a package it installed. */
const isManifest = (path: string) =>
  /(?:^|\/)package\.json$/.test(path) && !path.startsWith("node_modules/");

interface Program {
  /** When the last of its files came, while more follow. */
  arriving?: number;
  revision: number;
  files: Map<string, string>;
  /** The packages from the registry it has, or knows it can't have, each with the version it was
   * asked at. Another map once the project's package.json changed. */
  packages: Map<string, Asked & { got: Package }>;
  /** The service, and the project's tsconfig.json whose libraries it has. */
  service?: { tsconfig: string | undefined; made: Promise<TypeScriptProject> };
}

/** Each instance's programs, the most recently used last. */
const instances = new WeakMap<ServerContext["storage"], Map<string, Program>>();
/** Each instance's packages, shared by its programs. */
const stores = new WeakMap<ServerContext["storage"], ReturnType<typeof packageStore>>();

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

/** A package that the platform declares. */
const declared = (files: Readonly<Record<string, string>>): Package => ({
  state: "here",
  files: new Map(Object.entries(files)),
  others: new Set(),
  size: Object.values(files).reduce((n, text) => n + text.length, 0),
});

const methods = {
  async work({ storage }, id, { since, put, removed }, question) {
    const programs = instances.get(storage) ?? new Map<string, Program>();
    instances.set(storage, programs);
    const program: Program | undefined =
      since === 0 ? { revision: 0, files: new Map(), packages: new Map() } : programs.get(id);
    if (program?.revision !== since) return { behind: true };
    program.revision++;
    for (const path of removed) program.files.delete(path);
    for (const [path, text] of put) program.files.set(path, text);
    // the versions are the project's to say: said anew, they are looked at again
    if ([...removed, ...put.map(([path]) => path)].some(isManifest)) program.packages = new Map();
    for (const [name, { got }] of program.packages)
      if (got.state === "failed" && got.until < Date.now()) program.packages.delete(name);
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
    service.setPackages(program.packages);
    service.setFiles(program.files);
    if (text !== undefined) service.setFile(args[0], text);
    const answer = service[name](args[0], args[1] ?? 0);
    const missing = service.missing().map((p) => p.name);
    return { answer, missing, given: [...program.packages.keys()] };
  },
  async types({ storage }, id, names, own = {}) {
    const program = instances.get(storage)?.get(id);
    const service = await program?.service?.made;
    if (!program || !service) return;
    const store = stores.get(storage) ?? packageStore();
    stores.set(storage, store);
    const { packages } = program;
    const wanted = service.missing().filter((p) => names.includes(p.name));
    const get = async () => {
      for (let next = wanted.shift(); next; next = wanted.shift()) {
        const { name, range } = next;
        let got = own[name] ? declared(own[name]) : await store.load(name, range);
        // the project asks for others meanwhile, or another question got it
        if (program.packages !== packages) return;
        const has = packages.get(name);
        if (has?.got.state === "here" && has.range === range) continue;
        let size = 0;
        for (const [path, text] of program.files)
          if (path.startsWith("node_modules/")) size += text.length;
        for (const p of packages.values())
          if (p.name !== name && p.got.state === "here") size += p.got.size;
        if (got.state === "here" && size + got.size > MAX_PACKAGES) got = { state: "too-large" };
        packages.set(name, { name, range, got });
        // its types apart, of the version there was
        if (has) packages.delete(typesOf(name));
      }
    };
    // a few at once: an archive is held while it is read
    await Promise.all([get(), get()]);
  },
} satisfies ServerOf<TypeScriptWorkApi>;

export const server = defineServer(methods);
