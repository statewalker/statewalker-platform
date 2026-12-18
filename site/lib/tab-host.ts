// The platform's app runtime in this tab, on CellB. These are the platform's own cells
// (core.app-runtime) as the three Durable Object classes every host runs (AppRuntimeDO,
// FragmentDO, ProfileDO), held by CellB's runtime in this page (createCellRuntime), each with its
// own SQLite database: sqlite-wasm, in memory. Requests go through the platform's one edge
// (core.edge), as on every host. This is core.host.node's in-process host (localHost), with
// sqlite-wasm in place of node:sqlite and without its files and alarms bookkeeping.
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import {
  createCellRuntime,
  DurableObject,
  type DurableObjectStub,
  runInDurableObject,
  wasmMemoryOpener,
} from "@statewalker/cellb";
import { hex } from "@statewalker/core.access";
import {
  apiPath,
  dispatch,
  type Env,
  FragmentCell,
  type Kind,
  ProfileCell,
  RuntimeCell,
} from "@statewalker/core.app-runtime";
import { edge } from "@statewalker/core.edge";
import type { Catalog } from "@statewalker/core.kernel";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { catalog as templateCatalog } from "../../apps/template/catalog.ts";

const BINDINGS = {
  runtime: { binding: "RUNTIME", className: "AppRuntimeDO" },
  fragment: { binding: "FRAGMENT", className: "FragmentDO" },
  profile: { binding: "PROFILE", className: "ProfileDO" },
} as const;

type Ctx = { id: { name?: string; toString(): string }; storage: never };

let sqlite: Promise<Parameters<typeof wasmMemoryOpener>[0]> | undefined;

/** Starts the host over `catalog` (by default the template application's). */
export async function startTabHost({ catalog = templateCatalog }: { catalog?: Catalog } = {}) {
  sqlite ??= sqlite3InitModule() as never;
  const awake = new Set<string>(); // the objects CellB holds now, as `<kind>:<name>`

  abstract class Cell extends DurableObject<Env> {
    abstract cell: object & { alarm?(): unknown };
    abstract kind: Kind;
    get #ctx() {
      return this.ctx as unknown as Ctx;
    }
    protected woke() {
      const { id } = this.#ctx;
      awake.add(`${this.kind}:${id.name ?? id.toString()}`);
      return this.#ctx.storage;
    }
    call(method: string, args: unknown[] = []) {
      return dispatch(this.kind, this.cell, method, args);
    }
    alarm() {
      return this.cell.alarm?.();
    }
  }
  class AppRuntimeDO extends Cell {
    kind = "runtime" as const;
    cell = new RuntimeCell(this.woke(), this.env, catalog);
  }
  class FragmentDO extends Cell {
    kind = "fragment" as const;
    cell = new FragmentCell(this.woke(), catalog, this.env.RUNTIME);
  }
  class ProfileDO extends Cell {
    kind = "profile" as const;
    cell = new ProfileCell(this.woke());
  }

  const keys = generateKeypair();
  const runtime = createCellRuntime({
    worker: {
      default: { fetch: (request: Request, env: Env) => edge(request, env) },
      AppRuntimeDO,
      FragmentDO,
      ProfileDO,
    },
    durableObjects: Object.fromEntries(
      Object.values(BINDINGS).map(({ binding, className }) => [binding, { className }]),
    ),
    vars: {
      AUTH_PUBLIC_KEY: hex(keys.publicKey),
      AUTH_SECRET_KEY: hex(keys.secretKey),
      AUTH_DEV: "1", // the development issuer: sign in by name
    },
    openSql: wasmMemoryOpener(await sqlite),
    // the objects stay until `restart()`; their databases are in memory, so they stay open
    hibernateAfterMs: false,
  } as never);
  const env = runtime.env as unknown as Env;
  const stubOf = (kind: Kind, name: string) =>
    (
      env[BINDINGS[kind].binding] as unknown as { getByName(n: string): DurableObjectStub }
    ).getByName(name);

  /** A request to the edge, as a page or an agent sends it over HTTP. */
  const fetch = (path: string, init: { body?: unknown; token?: string } = {}) => {
    const headers: Record<string, string> = {};
    if (init.token) headers.authorization = `Bearer ${init.token}`;
    const body = init.body === undefined ? undefined : JSON.stringify(init.body);
    const method = body === undefined ? "GET" : "POST";
    return edge(new Request(`https://tab${path}`, { method, headers, body }), env);
  };
  const tokens = new Map<string, string>();
  /** A user's session token from the development issuer (`/auth/dev-login`). */
  const login = async (user: string) => {
    if (!tokens.has(user)) {
      const res = await fetch("/auth/dev-login", { body: { user } });
      tokens.set(user, ((await res.json()) as { token: string }).token);
    }
    return tokens.get(user) as string;
  };
  const userOf = (runtime: string) => runtime.split("/")[0] as string;

  /** A Durable Object's method through the edge's JSON API, as a host's scenario calls it. */
  const api = async (kind: Kind, name: string, method: string, ...args: unknown[]) => {
    const res = await fetch(apiPath(kind, method, name), {
      body: { name, args },
      token: await login(userOf(name)),
    });
    const reply = (await res.json()) as { value?: unknown; error?: string };
    if (reply.error) throw new Error(reply.error);
    return reply.value as never;
  };

  const channels = new Set<MessageChannel>();
  const closeChannels = () => {
    for (const c of channels) {
      c.port1.close();
      c.port2.close();
    }
    channels.clear();
  };

  return {
    login,
    api,
    /** Any request to the edge, with a user's token: `/runtimes/<user>/<name>/...`. */
    async request(path: string, body?: unknown, user = "alice") {
      const res = await fetch(path, { body, token: await login(user) });
      return { status: res.status, json: await res.json().catch(() => null) };
    },
    /** A subscriber connection to a runtime's view hub, as a page tab holds one. */
    async connect(name: string): Promise<MessagePort> {
      const cell = await runInDurableObject(
        stubOf("runtime", name),
        (o: { cell: RuntimeCell }) => o.cell,
      );
      const admitted = cell.admit(await login(userOf(name)), name, "runtime");
      if ("error" in admitted) throw new Error(admitted.error);
      const channel = new MessageChannel();
      channels.add(channel);
      cell.connect("runtime", channel.port1 as never, admitted, () => channel.port1.close());
      return channel.port2;
    },
    /** Every object goes to sleep, as an idle Durable Object is evicted: its storage stays, its
     * connections close, and the next call wakes it. */
    async restart() {
      closeChannels();
      runtime.hibernateIdle(0);
      awake.clear();
    },
    /** The objects awake now, as `<class>:<name>`. */
    awake: () => [...awake],
    /** Stops the host and its databases. */
    async close() {
      closeChannels();
      await runtime.close();
    },
  };
}

export type TabHost = Awaited<ReturnType<typeof startTabHost>>;
