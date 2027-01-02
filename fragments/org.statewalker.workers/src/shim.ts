// The main module of the Worker that a project's bundle runs in (statewalker/statewalker-platform#381),
// as source: the Worker Loader takes text. The bundle is imported as it is, and gets what wrangler
// gives it: its variables, a namespace for each Durable Object binding, its static files. What it asks
// of a namespace goes to the project's instance (server.ts), which runs each object in a facet.
//
// A request and an answer cross as values, whole: a stream would keep the instance from sleeping. An
// error comes back as a value too, thrown anew where the call was made: one thrown over RPC is logged
// by each host it passes.

import { WHERE } from "@statewalker/fragment.scripts/again";
import type { WorkerConfig } from "./wrangler.js";

export const MAIN = "main.js";
export const APP = "app.js";
export const STEPS = "steps.js";
/** Where a loaded Worker says why its bundle does not start. */
export const CHECK = "check.js";

/** How a line of the console, or an error, is told to the instance. */
export interface Line {
  at: number;
  level: "debug" | "info" | "warn" | "error";
  text: string;
  /** The Durable Object it is from. */
  object?: string;
  /** The error it tells of, else where it was written. */
  thrown: Thrown;
}
export interface Thrown {
  name: string;
  message: string;
  stack?: string;
  /** Where the bundle starts in the host's lines (`located`). */
  placed?: { stack?: string; line: number };
}
export type Told<T> = { value: T } | { thrown: Thrown };

/** A request and an answer, as values. */
export interface Asked {
  url: string;
  method: string;
  headers: [name: string, value: string][];
  body?: Uint8Array;
}
export interface Answered {
  status: number;
  headers: [name: string, value: string][];
  body?: Uint8Array;
}

/** What a Durable Object is asked. */
export type ObjectEvent =
  | { kind: "fetch"; request: Asked }
  | { kind: "call"; method: string; args: unknown[] }
  | { kind: "alarm"; info: { isRetry: boolean; retryCount: number } };

/** What the Worker and its Durable Objects call of the instance, for the time of an event. */
export interface HostCalls {
  log(lines: Line[]): Promise<void>;
  /** An event of the Durable Object `id` of class `className`. */
  object(
    className: string,
    id: string,
    name: string | null,
    event: ObjectEvent,
  ): Promise<Told<unknown>>;
  /** The alarm it set; null for none any more. */
  alarm(className: string, id: string, name: string | null, at: number | null): Promise<void>;
  /** A static file of the project. */
  asset(request: Asked): Promise<Answered>;
}

/** The Worker's own entrypoint. */
export interface LoadedWorker {
  answer(request: Asked, host: HostCalls): Promise<Told<Answered>>;
}
/** A Durable Object, as its facet is asked. */
export interface LoadedObject {
  statewalkerEvent(event: ObjectEvent, host: HostCalls): Promise<Told<unknown>>;
}
export const classOf = (className: string) => `Facet_${className}`;

/** Which Durable Object a facet is (its `ctx.props`): its class reads it as it is made. */
export interface ObjectProps {
  id: string;
  name: string | null;
}

/** The code that gives the stack `of` with its module by a name: Bun's has the whole of it, as a
 * data: address. */
const framed = (of: string) => `String(${of}).replace(/data:[^,\\s]*,[^:)\\s]*/g, "loaded.js")`;

/** A module that tells the line it ends at: a host may put lines of its own before it, or bundle it
 * with others, its functions before the rest (so a function says it, as the scripts' does). */
export const located = (code: string): string =>
  `${code}\n;globalThis.statewalkerPlaced = { stack: ${WHERE}(), line: ${code.split("\n").length + 1} }; function ${WHERE}() { return ${framed("new Error().stack")}; }\n//# sourceURL=${APP}\n`;

const json = (value: unknown) => JSON.stringify(value) ?? "undefined";

/** Says why the bundle does not start. */
export const checkModule = (
  counted: boolean,
): string => `import { WorkerEntrypoint } from "cloudflare:workers";
${counted ? `import { reset } from "./${STEPS}";` : "const reset = () => {};"}
export default class extends WorkerEntrypoint {
  async why() {
    reset();
    try {
      await import("./${APP}");
      return null;
    } catch (e) {
      return { name: e?.name ?? "Error", message: String(e?.message ?? e), stack: e?.stack && ${framed("e.stack")}, placed: globalThis.statewalkerPlaced };
    }
  }
}
`;

/** The main module. `counted`: the bundle counts its steps, anew for each event. */
export const shim = (
  config: WorkerConfig,
  counted: boolean,
): string => `import * as workers from "cloudflare:workers";
${counted ? `import { reset } from "./${STEPS}";` : "const reset = () => {};"}
import "./console.js";
import * as app from "./${APP}";
import { lines } from "./console.js";
const { DurableObject, WorkerEntrypoint } = workers;
const OBJECTS = ${json(config.objects)};
const ASSETS = ${json(config.assets?.binding)};

const thrownOf = (e) => e instanceof Error || (e && typeof e === "object" && "message" in e)
  ? { name: String(e.name ?? "Error"), message: String(e.message), ...(e.stack && { stack: ${framed("e.stack")} }), placed: globalThis.statewalkerPlaced }
  : { name: "Error", message: String(e) };
const again = ({ name, message, stack }) => {
  const error = Object.assign(new Error(message), { name });
  // where it was thrown first
  if (stack) Object.defineProperty(error, "stack", { configurable: true, writable: true, value: stack });
  return error;
};
const valueOf = (told) => {
  if (told.thrown) throw again(told.thrown);
  return told.value;
};
/** What an event was given to call, kept past the call: a parameter's stubs live as long as it, and
 * what an event waits for may go on. */
const keep = (given) => Object.fromEntries(Object.entries(given).map(([name, call]) => [name, call.dup?.() ?? call]));
const letGo = (host) => {
  for (const call of Object.values(host)) call[Symbol.dispose]?.();
};
const NO_BODY = [101, 204, 205, 304];
const askedOf = async (request) => {
  if (request.headers.get("upgrade")) throw new Error("WebSockets are not carried here yet");
  const { url, method, body } = request;
  return { url, method, headers: [...request.headers], ...(body && { body: new Uint8Array(await request.arrayBuffer()) }) };
};
const requestOf = ({ url, ...init }) => new Request(url, { ...init, redirect: "manual" });
const answeredOf = async (response) => {
  if (response.status === 101 || response.webSocket) throw new Error("WebSockets are not carried here yet");
  const { status, body } = response;
  return { status, headers: [...response.headers], ...(body && { body: new Uint8Array(await response.arrayBuffer()) }) };
};
const responseOf = ({ status, headers, body }) =>
  new Response(NO_BODY.includes(status) ? null : (body ?? null), { status, headers });

// ---- ids: a name's is its SHA-256, computed at once, as idFromName answers without a promise ------

const K = [];
const H = [];
for (let n = 2; K.length < 64; n++) {
  let prime = true;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
  if (!prime) continue;
  const part = (x) => ((x - Math.floor(x)) * 0x100000000) >>> 0;
  if (H.length < 8) H.push(part(Math.sqrt(n)));
  K.push(part(Math.cbrt(n)));
}
const rotate = (x, n) => (x >>> n) | (x << (32 - n));
function sha256(text) {
  const bytes = new TextEncoder().encode(text);
  const blocks = new DataView(new ArrayBuffer(((bytes.length + 72) >> 6) << 6));
  bytes.forEach((b, i) => blocks.setUint8(i, b));
  blocks.setUint8(bytes.length, 0x80);
  blocks.setUint32(blocks.byteLength - 4, bytes.length * 8);
  const h = [...H];
  const w = new Array(64);
  for (let at = 0; at < blocks.byteLength; at += 64) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) { w[i] = blocks.getUint32(at + i * 4); continue; }
      const [x, y] = [w[i - 15], w[i - 2]];
      w[i] = (w[i - 16] + (rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3)) + w[i - 7] + (rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10))) | 0;
    }
    let [a, b, c, d, e, f, g, last] = h;
    for (let i = 0; i < 64; i++) {
      const t = (last + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const u = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      [last, g, f, e, d, c, b, a] = [g, f, e, (d + t) | 0, c, b, a, (t + u) | 0];
    }
    [a, b, c, d, e, f, g, last].forEach((v, i) => { h[i] = (h[i] + v) | 0; });
  }
  return h.map((v) => (v >>> 0).toString(16).padStart(8, "0")).join("");
}
class ObjectId {
  constructor(id, name) {
    this.id = id;
    if (name !== undefined) this.name = name;
  }
  toString() { return this.id; }
  equals(other) { return String(other) === this.id; }
}

// ---- the bindings, over the host of an event ------------------------------------------------------

/** \`host()\`: the one of the event that goes on. */
function namespaceOf(className, host) {
  const stubOf = (id) => {
    const send = async (event) => {
      const its = host();
      // before those that the object writes
      await flush(its);
      return valueOf(await its.object(className, String(id), id.name ?? null, event));
    };
    const own = {
      id,
      name: id.name,
      fetch: async (input, init) =>
        responseOf(await send({ kind: "fetch", request: await askedOf(new Request(input, init)) })),
    };
    return new Proxy(own, {
      get: (target, method) =>
        // no promise, though it answers any other name
        method in target || typeof method === "symbol" || method === "then"
          ? target[method]
          : (...args) => send({ kind: "call", method, args }),
    });
  };
  const its = {
    idFromName: (name) => new ObjectId(sha256(className + "\\n" + name), String(name)),
    idFromString: (id) => {
      if (!/^[0-9a-f]{64}$/.test(id)) throw new TypeError("Invalid Durable Object ID: must be 64 hex digits");
      return new ObjectId(id);
    },
    newUniqueId: () =>
      new ObjectId([...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("")),
    get: stubOf,
    getByName: (name) => stubOf(its.idFromName(name)),
    jurisdiction: () => its,
  };
  return its;
}
function envOf(vars, host) {
  const env = { ...vars };
  for (const { binding, className } of OBJECTS) env[binding] = namespaceOf(className, host);
  if (ASSETS) env[ASSETS] = {
    fetch: async (input, init) => responseOf(await host().asset(await askedOf(new Request(input, init)))),
  };
  return env;
}
/** The bindings are \`env\` of "cloudflare:workers" too, where the host has \`withEnv\`. */
const withEnv = (env, run) => (workers.withEnv ? workers.withEnv(env, run) : run());

/** Sends what the console was told, if anything. */
const flush = async (host, object) => {
  if (lines.length) await host.log(lines.splice(0).map((l) => (object ? { ...l, object } : l)));
};
/** The \`waitUntil\` of each context, and what the events that go on there were given. */
const waiting = new WeakMap();
/** \`ctx.waitUntil\`, telling the event what it was given, until \`over\`. */
const waits = (ctx) => {
  let its = waiting.get(ctx);
  if (!its) {
    const real = ctx.waitUntil?.bind(ctx);
    const events = new Set();
    its = { real, events };
    waiting.set(ctx, its);
    Object.defineProperty(ctx, "waitUntil", {
      configurable: true,
      value: (promise) => {
        const given = Promise.resolve(promise).catch((e) => console.error(e));
        for (const all of events) all.push(given);
        real?.(given);
      },
    });
  }
  const { real, events } = its;
  const all = [];
  events.add(all);
  return { all, real, over: () => events.delete(all) };
};
/** Lets go of an event's host once nothing it started goes on. */
async function settle(all, host, object, alarm) {
  for (let n = -1; n !== all.length; ) {
    n = all.length;
    await Promise.all(all);
  }
  await flush(host, object).catch(() => {});
  await alarm?.().catch(() => {});
  letGo(host);
}

export default class extends WorkerEntrypoint {
  async answer(asked, given) {
    const request = requestOf(asked);
    const host = keep(given);
    const { all, real, over } = waits(this.ctx);
    const env = envOf(this.env, () => host);
    let told;
    reset();
    try {
      const value = await withEnv(env, async () => {
        const its = app.default;
        const handler = typeof its === "function" ? new its(this.ctx, env) : its;
        if (typeof handler?.fetch !== "function")
          throw new Error("The Worker's main module has no default export with a fetch handler");
        return typeof its === "function" ? handler.fetch(request) : handler.fetch(request, env, this.ctx);
      });
      if (!(value instanceof Response))
        throw new TypeError("The fetch handler answered " + (value === null ? "null" : typeof value) + ", not a Response");
      told = { value: await answeredOf(value) };
    } catch (e) {
      told = { thrown: thrownOf(e) };
    }
    const settled = settle(all, host).finally(over);
    if (all.length) real(settled);
    else await settled;
    return told;
  }
}

// ---- the Durable Objects --------------------------------------------------------------------------

const TABLE = "_statewalker_alarm";
/** Gives a facet's context what a facet has not: the id and the name of its object, and an alarm,
 * kept in its own storage and told to the instance after each event. */
function prepare(ctx) {
  const { id, name } = ctx.props;
  const { storage } = ctx;
  const { sql } = storage;
  const table = () => sql.exec("create table if not exists " + TABLE + " (at integer)");
  const alarm = {
    get: () => {
      table();
      return sql.exec("select at from " + TABLE).toArray()[0]?.at ?? null;
    },
    set: (at) => {
      table();
      sql.exec("delete from " + TABLE);
      if (at !== null) sql.exec("insert into " + TABLE + " values (?)", at);
    },
  };
  const define = (on, values) => {
    for (const [key, value] of Object.entries(values))
      Object.defineProperty(on, key, { configurable: true, value });
  };
  const deleteAll = storage.deleteAll?.bind(storage);
  define(storage, {
    getAlarm: async () => alarm.get(),
    setAlarm: async (at) => alarm.set(Number(at)),
    deleteAlarm: async () => alarm.set(null),
    deleteAll: async (...args) => deleteAll?.(...args),
  });
  define(ctx, { storage, id: new ObjectId(id, name ?? undefined) });
  return alarm;
}

function objectClass(Base, className) {
  if (typeof Base !== "function")
    throw new Error("wrangler.json names the Durable Object class " + className + ", which the main module does not export");
  return class extends Base {
    #alarm;
    #hosts;
    #label;
    constructor(ctx, vars) {
      const alarm = prepare(ctx);
      const hosts = [];
      const env = envOf(vars, () => {
        const host = hosts.at(-1);
        if (!host) throw new Error("A Durable Object reaches the Worker's other bindings while it answers, not on its own");
        return host;
      });
      super(ctx, env);
      this.#alarm = alarm;
      this.#hosts = hosts;
      this.#label = className + " " + (ctx.id.name ?? String(ctx.id).slice(0, 8));
    }
    async statewalkerEvent(event, given) {
      const host = keep(given);
      const hosts = this.#hosts;
      hosts.push(host);
      const { all, real, over: waited } = waits(this.ctx);
      const { id } = this.ctx;
      let known = this.#alarm.get();
      const tell = async () => {
        const at = this.#alarm.get();
        if (at === known) return;
        known = at;
        await host.alarm(className, String(id), id.name ?? null, at);
      };
      let told;
      reset();
      try {
        told = { value: await this.#handle(event) };
      } catch (e) {
        told = { thrown: thrownOf(e) };
      }
      const over = settle(all, host, this.#label, tell).finally(() => {
        waited();
        hosts.splice(hosts.indexOf(host), 1);
      });
      if (all.length) {
        await tell();
        real?.(over);
      } else await over;
      return told;
    }
    async #handle(event) {
      if (event.kind === "fetch") {
        if (typeof this.fetch !== "function") throw new TypeError(className + " has no fetch handler");
        const value = await this.fetch(requestOf(event.request));
        if (!(value instanceof Response)) throw new TypeError("The fetch handler of " + className + " answered no Response");
        return answeredOf(value);
      }
      if (event.kind === "alarm") {
        // over as it starts, unless the handler sets another: the instance knows
        this.#alarm.set(null);
        return void (await this.alarm?.(event.info));
      }
      const { method, args } = event;
      if (method === "constructor" || typeof super[method] !== "function" || method in Object.prototype)
        throw new TypeError(className + " has no method " + method);
      return super[method](...args);
    }
  };
}
${config.classes.map((c) => `export const ${classOf(c)} = objectClass(app[${json(c)}], ${json(c)});`).join("\n")}
`;

/** Keeps what the bundle writes to the console, from its first line on, until an event sends it. */
export const consoleModule = (maxLine: number): string => `export const lines = [];
const plain = (key, value) =>
  typeof value === "bigint" ? String(value)
  : value instanceof Error ? { name: value.name, message: value.message }
  : value instanceof Map ? Object.fromEntries(value)
  : value instanceof Set ? [...value]
  : ArrayBuffer.isView(value) || value instanceof ArrayBuffer ? value.byteLength + " bytes"
  : value;
const text = (value) => {
  if (typeof value === "string") return value;
  if (value instanceof Error) return String(value);
  try {
    return JSON.stringify(value, plain) ?? String(value);
  } catch {
    return String(value);
  }
};
const LEVELS = { log: "info", info: "info", debug: "debug", trace: "debug", dir: "info", warn: "warn", error: "error" };
for (const [method, level] of Object.entries(LEVELS))
  console[method] = (...values) => {
    const said = values.map(text).join(" ");
    if (lines.length >= 1000) return;
    const { stack } = values.find((value) => value instanceof Error) ?? new Error();
    lines.push({
      at: Date.now(),
      level,
      text: said.length > ${maxLine} ? said.slice(0, ${maxLine}) + "…" : said,
      thrown: { name: "", message: "", stack: ${framed("stack")}, placed: globalThis.statewalkerPlaced },
    });
  };
`;
