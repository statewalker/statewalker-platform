// The kernel's Worker part (`@statewalker/kernel-legacy.core/worker`, statewalker-root#735): what runs
// inside a Workers runtime (workerd, CellB, Cloudflare). It imports `cloudflare:workers`, so only
// a Worker loads it.
//
// - `serveFragment(FragmentClass, { id })`: a fragment's entrypoint. The host calls it through a
//   service binding with the instance name and the envelope; it resolves `getByName(<app
//   runtime>/<fragment id>)` and calls the method, or forwards an HTTP request to the instance's
//   `fetch` (statewalker-root#813). Nothing outside reaches an instance.
// - `appRuntimeObject(options)`: the app runtime's Durable Object, `AppRuntime` inside it. It
//   owns the links to the fragment instances (`connect`): made on first call, made again after
//   any error, never stored.
// - `serveIngress(options)`: the ingress Worker. Every request of the host reaches it unchanged
//   (statewalker/cellb.dev#447); `/runtimes/<user>/<name>/…` goes to the app runtime object
//   `getByName("<user>/<name>")`, and nothing else is routed.

import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import type { FilesApi } from "@statewalker/webrun-files";
import { createAppRuntime } from "./app-runtime.js";
import {
  AppRuntime,
  type AppRuntimeHost,
  type FragmentModule,
  type InstanceLink,
} from "./app-runtime-object.js";
import { isFragmentId } from "./ids.js";
import type { RuntimeCatalog } from "./resolver.js";
import {
  loadRuntimeConfiguration,
  RUNTIME_CONFIGURATION_KEY,
  RuntimeConfigurationError,
  type RuntimeOverlay,
  type RuntimeStorage,
} from "./runtime-configuration.js";

/** The roles of the access list. */
export type Role = "owner" | "editor" | "viewer";

/**
 * What every call into a fragment instance carries: who calls, in which app runtime, with which
 * role. `principal` and `role` are `null` until identity and access land
 * (statewalker-root#740).
 */
export interface Envelope {
  readonly appRuntime: string;
  readonly principal: string | null;
  readonly role: Role | null;
}

/** What a fragment's entrypoint answers to: `invoke` on the instance the name gives. */
export interface FragmentEntrypointApi {
  invoke(name: string, envelope: Envelope, method: string, args: readonly unknown[]): unknown;
  /**
   * An HTTP request for the instance's own `fetch`, the instance name and the envelope in its
   * `INSTANCE_HEADER` and `ENVELOPE_HEADER` (statewalker-root#813). A plain fetch through the
   * service binding, not RPC: a WebSocket upgrade and a streamed body pass unchanged.
   */
  fetch(request: Request): Promise<Response>;
}

/**
 * The header of a forwarded request that names the fragment instance (`<app runtime>/<fragment
 * id>`). Only the app runtime sets it: a fragment's entrypoint is reached through its service
 * binding alone. The instance does not see it.
 */
export const INSTANCE_HEADER = "x-statewalker-instance";

/**
 * The header of a forwarded request that holds the envelope, as JSON: set by the app runtime,
 * checked by the entrypoint, and passed to the instance as checked (`appRuntime`, `principal`,
 * `role`, nothing else).
 */
export const ENVELOPE_HEADER = "x-statewalker-envelope";

/** A Durable Object namespace, as far as the kernel uses it. */
interface Namespace {
  getByName(name: string): unknown;
}

/** One segment of an app runtime's id: decoded, non-empty, no `/`, not `.` or `..`. */
function isSegment(value: string): boolean {
  return value !== "" && value !== "." && value !== ".." && !value.includes("/");
}

/** Whether `id` is an app runtime's id, `<user>/<name>`. */
export function isAppRuntimeId(id: unknown): id is string {
  if (typeof id !== "string") return false;
  const parts = id.split("/");
  return parts.length === 2 && parts.every(isSegment);
}

/** The fragment instance of `fragmentId` in the app runtime `appRuntime`. */
export function instanceNameOf(appRuntime: string, fragmentId: string): string {
  return `${appRuntime}/${fragmentId}`;
}

/** The app runtime and the fragment an instance name names; `undefined` for anything else. */
export function parseInstanceName(
  name: unknown,
): { readonly appRuntime: string; readonly fragmentId: string } | undefined {
  if (typeof name !== "string") return undefined;
  const parts = name.split("/");
  if (parts.length !== 3) return undefined;
  const [user = "", runtime = "", fragmentId = ""] = parts;
  const appRuntime = `${user}/${runtime}`;
  if (!isAppRuntimeId(appRuntime) || !isFragmentId(fragmentId)) return undefined;
  return { appRuntime, fragmentId };
}

/** The methods a Durable Object class answers to by RPC that are not its runtime's handlers. */
const RESERVED = new Set([
  "constructor",
  "fetch",
  "alarm",
  "webSocketMessage",
  "webSocketClose",
  "webSocketError",
]);

/** The public methods of a fragment instance class: what `invoke` may call. */
function callableMethods(FragmentClass: abstract new (...args: never[]) => object): Set<string> {
  const methods = new Set<string>();
  let proto: object | null = FragmentClass.prototype;
  while (proto && proto !== Object.prototype && proto !== DurableObject.prototype) {
    for (const key of Object.getOwnPropertyNames(proto)) {
      if (RESERVED.has(key) || key.startsWith("_")) continue;
      const descriptor = Object.getOwnPropertyDescriptor(proto, key);
      if (typeof descriptor?.value === "function") methods.add(key);
    }
    proto = Object.getPrototypeOf(proto);
  }
  return methods;
}

function checkEnvelope(envelope: unknown): asserts envelope is Envelope {
  const e = envelope as Partial<Envelope> | null;
  if (!e || typeof e !== "object" || !isAppRuntimeId(e.appRuntime)) {
    throw new TypeError("The envelope names no app runtime");
  }
}

/** How a fragment's entrypoint finds its instances. */
export interface ServeFragmentOptions {
  /** The fragment's id: an instance name must be `<app runtime>/<id>`. */
  readonly id: string;
  /** The Durable Object binding of the instance class; `FRAGMENT` by default. */
  readonly binding?: string;
}

/**
 * A fragment's entrypoint: the Worker entrypoint the host calls through a service binding. Its
 * `invoke(name, envelope, method, args)` checks that `name` is `<envelope.appRuntime>/<id>` and
 * that `method` is a public method of `FragmentClass`, then calls
 * `getByName(name)[method](envelope, ...args)`. Arguments and results cross as cloneable values.
 *
 * Its `fetch` takes a request the app runtime forwards (`/runtimes/<user>/<name>/fragments/<id>/…`,
 * statewalker-root#813): the instance name and the envelope in `INSTANCE_HEADER` and
 * `ENVELOPE_HEADER`, checked as for `invoke`, then the request goes to the instance's own `fetch`
 * with the checked envelope and without the name. Anything else answers 404: a fragment instance
 * is reachable only through its app runtime.
 *
 * ```js
 * export class NotesInstance extends DurableObject {
 *   async add(envelope, text) { … }
 * }
 * export const NotesEntrypoint = serveFragment(NotesInstance, { id: "org.statewalker.notes" });
 * ```
 */
export function serveFragment(
  FragmentClass: abstract new (...args: never[]) => object,
  options: ServeFragmentOptions,
): new (
  ctx: never,
  env: never,
) => WorkerEntrypoint & FragmentEntrypointApi {
  const { id, binding = "FRAGMENT" } = options;
  if (!isFragmentId(id)) throw new TypeError(`serveFragment: "${id}" is not a fragment id`);
  const methods = callableMethods(FragmentClass);
  return class FragmentEntrypoint extends WorkerEntrypoint<Record<string, unknown>> {
    async invoke(
      name: string,
      envelope: Envelope,
      method: string,
      args: readonly unknown[],
    ): Promise<unknown> {
      checkEnvelope(envelope);
      if (name !== instanceNameOf(envelope.appRuntime, id)) {
        throw new Error(`"${String(name)}" is not an instance of "${id}" in its app runtime`);
      }
      if (typeof method !== "string" || !methods.has(method)) {
        throw new Error(`"${id}" has no method "${String(method)}"`);
      }
      if (!Array.isArray(args)) throw new TypeError("The arguments are not an array");
      const namespace = this.env[binding] as Namespace | undefined;
      if (!namespace) throw new Error(`"${id}" has no Durable Object binding "${binding}"`);
      const stub = namespace.getByName(name) as Record<string, (...a: unknown[]) => unknown>;
      const { appRuntime, principal = null, role = null } = envelope;
      return await stub[method]?.({ appRuntime, principal, role }, ...args);
    }

    async fetch(request: Request): Promise<Response> {
      const name = request.headers.get(INSTANCE_HEADER);
      const raw = request.headers.get(ENVELOPE_HEADER);
      let envelope: unknown;
      try {
        envelope = raw === null ? undefined : JSON.parse(raw);
      } catch {
        envelope = undefined;
      }
      const e = envelope as Partial<Envelope> | undefined;
      if (
        !e ||
        typeof e !== "object" ||
        !isAppRuntimeId(e.appRuntime) ||
        name !== instanceNameOf(e.appRuntime, id)
      ) {
        return notFound("a fragment instance is reachable only through its app runtime");
      }
      const namespace = this.env[binding] as Namespace | undefined;
      if (!namespace) return notFound(`"${id}" has no Durable Object binding "${binding}"`);
      const checked: Envelope = {
        appRuntime: e.appRuntime,
        principal: e.principal ?? null,
        role: e.role ?? null,
      };
      const headers = new Headers(request.headers);
      headers.delete(INSTANCE_HEADER);
      headers.set(ENVELOPE_HEADER, JSON.stringify(checked));
      const stub = namespace.getByName(name) as { fetch(r: Request): Promise<Response> };
      return stub.fetch(new Request(request.url, { ...requestInit(request), headers }));
    }
  };
}

/** A fragment's in-process module, or a function loading it. */
export type ModuleSource = FragmentModule | (() => FragmentModule | Promise<FragmentModule>);

/** What the app runtime object runs: the host's catalog, the fragments' modules and Workers. */
export interface AppRuntimeObjectOptions<Env = Record<string, unknown>> {
  /** The host's catalog of features and fragments; app runtimes are created against it. */
  readonly catalog: RuntimeCatalog;
  /** The fragments' in-process modules, by fragment id. */
  readonly modules: Readonly<Record<string, ModuleSource>>;
  /**
   * The service binding to each fragment's entrypoint (`serveFragment`), by fragment id: how
   * the object reaches the fragment's instances.
   */
  readonly services: Readonly<Record<string, string>>;
  /** The app runtime's files. Required: each host decides where they live. */
  readonly files: (ctx: unknown, env: Env) => FilesApi;
  /** The path before `runtimes/`: `/` by default. */
  readonly base?: string;
  /**
   * The Workers runtime's globals that `/events` needs, as the Worker's own module sees them:
   * CellB gives them only to the files of the Worker's project, not to the packages they import.
   * Default: `globalThis`'s.
   */
  readonly globals?: {
    readonly WebSocketPair?: unknown;
    readonly Response?: unknown;
  };
}

/** How a request names an app runtime: its id and the path after it. */
export interface RuntimePath {
  readonly id: string;
  /** What follows `/runtimes/<user>/<name>`: `""`, or a path starting with `/`. */
  readonly rest: string;
}

/** `<user>/<name>` and the rest from `<base>runtimes/<user>/<name>[/…]`, decoded. */
export function runtimePathOf(pathname: string, base = "/"): RuntimePath | undefined {
  const prefix = `${base}runtimes/`;
  if (!pathname.startsWith(prefix)) return undefined;
  const [user = "", name = "", ...rest] = pathname.slice(prefix.length).split("/");
  const decode = (raw: string) => {
    try {
      return decodeURIComponent(raw);
    } catch {
      return undefined;
    }
  };
  const u = decode(user);
  const n = decode(name);
  if (u === undefined || n === undefined || !isSegment(u) || !isSegment(n)) return undefined;
  return { id: `${u}/${n}`, rest: rest.length ? `/${rest.join("/")}` : "" };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

function notFound(error: string): Response {
  return json({ error }, 404);
}

function errorResponse(error: unknown): Response {
  const e = error as { name?: string; message?: string };
  const name = typeof e?.name === "string" ? e.name : "Error";
  const message = typeof e?.message === "string" ? e.message : String(error);
  const status =
    name === "RuntimeConfigurationError" ||
    name === "RuntimeResolutionError" ||
    name === "SyntaxError"
      ? 400
      : name === "ContributionRemoved" || /^No command /.test(message)
        ? 404
        : 500;
  return json({ error: message, name }, status);
}

/**
 * The URL a request is forwarded to: `url` (its origin and query) at `/<segments joined>`. The
 * path is set, not resolved, so `//host/x` stays a path and never becomes the URL's host.
 */
export function forwardedUrl(url: URL, segments: readonly string[]): URL {
  const target = new URL(url);
  target.pathname = `/${segments.join("/")}`;
  return target;
}

/** What a forwarded copy of `request` is made with, but its headers: method, body, redirect. */
function requestInit(request: Request): RequestInit {
  const init: RequestInit & { duplex?: "half" } = {
    method: request.method,
    redirect: request.redirect,
    signal: request.signal,
  };
  if (request.body !== null && request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
    init.duplex = "half";
  }
  return init;
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  return text === "" ? {} : JSON.parse(text);
}

/**
 * The app runtime's Durable Object class: one object per app runtime, `getByName("<user>/<name>")`,
 * running `AppRuntime` over the object's storage. It answers, under `/runtimes/<user>/<name>`:
 *
 * - `PUT /` `{ application?, overlay? }`: create the app runtime against the catalog → 201
 *   `{ id }`; 409 when it exists.
 * - `GET /attach` → `{ id, fragments }`: the manifests' snapshot a client builds its Workspace from.
 * - `POST /commands/<command id>` `{ input }` → `{ result }`.
 * - `GET /events` with `Upgrade: websocket`: a hibernatable WebSocket getting every event,
 *   `{ type, payload }`.
 * - `/fragments/<fragment id>/<path>`, any method: the request, at `/<path>`, forwarded to the
 *   fragment instance's own `fetch` through the fragment's entrypoint (statewalker-root#813), for
 *   a fragment of this app runtime that has an instance and a service binding; 404 otherwise.
 *   WebSocket upgrades and streamed bodies pass unchanged.
 *
 * Who may call is not checked yet (statewalker-root#740).
 */
export function appRuntimeObject<Env extends Record<string, unknown> = Record<string, unknown>>(
  options: AppRuntimeObjectOptions<Env>,
): new (
  ctx: never,
  env: Env,
) => DurableObject<Env> {
  const base = options.base ?? "/";
  return class AppRuntimeObject extends DurableObject<Env> {
    #runtime: AppRuntime | undefined;
    #files: FilesApi | undefined;

    /** The `AppRuntime` of this object, made on its first request: its id comes from the URL. */
    #runtimeOf(id: string): AppRuntime {
      if (this.#runtime) {
        if (this.#runtime.id !== id) throw new Error(`This object is "${this.#runtime.id}"`);
        return this.#runtime;
      }
      const named = this.ctx.id.name;
      if (named !== undefined && named !== id) throw new Error(`This object is "${named}"`);
      this.#files ??= options.files(this.ctx, this.env);
      this.#runtime = new AppRuntime({
        id,
        storage: this.#storage(),
        files: this.#files,
        host: this.#host(id),
      });
      return this.#runtime;
    }

    #storage(): RuntimeStorage {
      const storage = this.ctx.storage;
      return { get: (key) => storage.get(key), put: (key, value) => storage.put(key, value) };
    }

    #host(id: string): AppRuntimeHost {
      const env = this.env;
      return {
        loadModule: async (fragmentId) => {
          const source = options.modules[fragmentId];
          if (!source) throw new Error(`No in-process module for "${fragmentId}"`);
          return typeof source === "function" ? await source() : source;
        },
        connect: (name): InstanceLink => {
          const parsed = parseInstanceName(name);
          if (!parsed || parsed.appRuntime !== id) {
            throw new Error(`"${name}" is not a fragment instance of "${id}"`);
          }
          const service = options.services[parsed.fragmentId];
          const entrypoint = service
            ? (env[service] as FragmentEntrypointApi | undefined)
            : undefined;
          if (!entrypoint) throw new Error(`No service binding to "${parsed.fragmentId}"`);
          const envelope: Envelope = { appRuntime: id, principal: null, role: null };
          return {
            call: async (method, args) => entrypoint.invoke(name, envelope, method, [...args]),
          };
        },
        publish: (type, payload) => {
          const message = JSON.stringify({ type, payload });
          for (const socket of this.ctx.getWebSockets()) {
            try {
              socket.send(message);
            } catch {
              // a closing socket: its close handler drops it
            }
          }
        },
      };
    }

    async fetch(request: Request): Promise<Response> {
      const url = new URL(request.url);
      const target = runtimePathOf(url.pathname, base);
      if (!target) return notFound("not an app runtime's path: /runtimes/<user>/<name>/");
      try {
        return await this.#route(request, target);
      } catch (error) {
        return errorResponse(error);
      }
    }

    async #route(request: Request, { id, rest }: RuntimePath): Promise<Response> {
      const method = request.method;
      if (rest === "" || rest === "/") {
        if (method !== "PUT") return json({ error: "method not allowed" }, 405);
        return this.#create(id, request);
      }
      if ((await this.ctx.storage.get(RUNTIME_CONFIGURATION_KEY)) === undefined) {
        return notFound(`no app runtime "${id}"`);
      }
      const runtime = this.#runtimeOf(id);
      if (rest === "/attach") {
        if (method !== "GET") return json({ error: "method not allowed" }, 405);
        const { fragments } = await runtime.attach();
        return json({ id, fragments });
      }
      if (rest.startsWith("/commands/")) {
        if (method !== "POST") return json({ error: "method not allowed" }, 405);
        const command = decodeURIComponent(rest.slice("/commands/".length));
        const body = (await readJson(request)) as { input?: unknown } | null;
        const result = await runtime.call(command, body?.input);
        return json({ result: result ?? null });
      }
      if (rest === "/events") {
        if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
          return json({ error: "a WebSocket upgrade is expected" }, 426);
        }
        const scope = (options.globals ?? globalThis) as {
          WebSocketPair?: new () => Record<0 | 1, WebSocket>;
          Response?: typeof Response;
        };
        const Pair = scope.WebSocketPair;
        if (!Pair) return json({ error: "no WebSockets on this runtime" }, 501);
        const pair = new Pair();
        this.ctx.acceptWebSocket(pair[1]);
        const Upgrade = scope.Response ?? Response;
        return new Upgrade(null, { status: 101, webSocket: pair[0] } as ResponseInit);
      }
      if (rest.startsWith("/fragments/")) return this.#forward(request, id, rest);
      return notFound(`no route "${rest}" in an app runtime`);
    }

    /** `/fragments/<fragment id>/<path>` → the instance's `fetch` at `/<path>`, through its entrypoint. */
    async #forward(request: Request, id: string, rest: string): Promise<Response> {
      const [, , raw = "", ...path] = rest.split("/");
      let fragmentId: string;
      try {
        fragmentId = decodeURIComponent(raw);
      } catch {
        return notFound("not a fragment id");
      }
      if (!isFragmentId(fragmentId)) return notFound(`"${raw}" is not a fragment id`);
      const document = await loadRuntimeConfiguration(this.#storage());
      const fragment = document?.resolved.fragments.find((f) => f.id === fragmentId);
      if (fragment?.placement !== "instance") {
        return notFound(`no fragment instance "${fragmentId}" in "${id}"`);
      }
      const service = options.services[fragmentId];
      const entrypoint = service
        ? (this.env[service] as FragmentEntrypointApi | undefined)
        : undefined;
      if (!entrypoint) return notFound(`no service binding to "${fragmentId}"`);
      const target = forwardedUrl(new URL(request.url), path);
      const envelope: Envelope = { appRuntime: id, principal: null, role: null };
      const headers = new Headers(request.headers);
      headers.set(INSTANCE_HEADER, instanceNameOf(id, fragmentId));
      headers.set(ENVELOPE_HEADER, JSON.stringify(envelope));
      // The headers go in with the request, not set on it afterwards: a runtime may rebuild a
      // WebSocket upgrade from the init it was made with (CellB does).
      return entrypoint.fetch(new Request(target, { ...requestInit(request), headers }));
    }

    async #create(id: string, request: Request): Promise<Response> {
      if ((await this.ctx.storage.get(RUNTIME_CONFIGURATION_KEY)) !== undefined) {
        return json({ error: `the app runtime "${id}" already exists` }, 409);
      }
      const body = (await readJson(request)) as {
        application?: { id: string; range?: string };
        overlay?: RuntimeOverlay;
      } | null;
      if (body === null || typeof body !== "object" || Array.isArray(body)) {
        throw new RuntimeConfigurationError(["the body is not an object"]);
      }
      await createAppRuntime(this.#storage(), {
        id,
        catalog: options.catalog,
        ...(body.application ? { application: body.application } : {}),
        ...(body.overlay ? { overlay: body.overlay } : {}),
      });
      return json({ id }, 201);
    }

    webSocketMessage(): void {
      // Events go one way: from the app runtime to its clients.
    }

    webSocketClose(socket: WebSocket, code: number, reason: string): void {
      try {
        socket.close(code, reason);
      } catch {
        // already closed
      }
    }
  };
}

/** Where the ingress sends app runtimes. */
export interface IngressOptions {
  /** The Durable Object binding of the app runtime class; `APP_RUNTIME` by default. */
  readonly binding?: string;
  /** The path before `runtimes/`: `/` by default. */
  readonly base?: string;
}

/**
 * The ingress Worker's handler: every request of the host reaches it with its URL unchanged.
 * `<base>runtimes/<user>/<name>/…` goes, unchanged, to the app runtime object
 * `getByName("<user>/<name>")`; anything else answers 404, fragment paths included.
 */
export function serveIngress(options: IngressOptions = {}): {
  fetch(request: Request, env: Record<string, unknown>): Promise<Response>;
} {
  const { binding = "APP_RUNTIME", base = "/" } = options;
  return {
    async fetch(request, env) {
      const target = runtimePathOf(new URL(request.url).pathname, base);
      if (!target) return notFound("no route: app runtimes are at /runtimes/<user>/<name>/");
      const namespace = env[binding] as Namespace | undefined;
      if (!namespace) return notFound(`no Durable Object binding "${binding}" for app runtimes`);
      const stub = namespace.getByName(target.id) as { fetch(r: Request): Promise<Response> };
      return stub.fetch(request);
    },
  };
}
