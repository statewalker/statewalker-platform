// The template application's app runtime, in this tab. These are the platform's own cells
// (core.app-runtime) and its one edge (core.edge), the code every host runs, with the Worker's env
// every host gives them: a namespace per Durable Object class whose `getByName(name).call(method,
// args)` clones what crosses, as RPC does. The hosts run the classes on CellB, workerd or
// Cloudflare; this tab calls the cells directly.
//
// The one stand-in is storage. A Durable Object's SQLite is replaced by a Map that answers the five
// statements of the cells' key-value table, so the page needs no WebAssembly. The real hosts use
// SQLite: node:sqlite in process, workerd's and Cloudflare's own, sqlite-wasm in a browser.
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
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { catalog } from "../../apps/template/catalog.ts";

type Row = Record<string, unknown>;

/** A Durable Object's storage, reduced to the cells' `kv` table. */
function kvStorage() {
  const rows = new Map<string, string>();
  const exec = (query: string, ...bind: unknown[]) => {
    const q = query.replace(/\s+/g, " ").trim();
    const [a, b] = bind.map(String);
    let out: Row[] = [];
    if (q.startsWith("CREATE TABLE IF NOT EXISTS kv")) out = [];
    else if (q === "SELECT v FROM kv WHERE k = ?") out = rows.has(a) ? [{ v: rows.get(a) }] : [];
    else if (q.startsWith("INSERT INTO kv")) rows.set(a, b);
    else if (q === "DELETE FROM kv WHERE k = ?") rows.delete(a);
    else if (q.startsWith("SELECT k, v FROM kv WHERE k >= ? AND k < ?"))
      out = [...rows]
        .filter(([k]) => k >= a && k < b)
        .sort(([x], [y]) => (x < y ? -1 : 1))
        .map(([k, v]) => ({ k, v }));
    else throw new Error(`this tab's storage answers only the kv table: ${q}`);
    return { toArray: () => out };
  };
  return { sql: { exec }, transaction: <T>(fn: () => Promise<T>) => fn() };
}

type Storage = ReturnType<typeof kvStorage>;

/** Starts the host: the three Durable Object classes, the edge, and the development issuer. */
export async function startTabHost() {
  const disks = new Map<string, Storage>(); // what survives a sleep
  const live = new Map<string, object>(); // the objects awake now
  const namespace = (kind: Kind, make: (storage: Storage) => object) => ({
    getByName: (name: string) => ({
      async call(method: string, args: unknown[] = []) {
        const key = `${kind}:${name}`;
        if (!disks.has(key)) disks.set(key, kvStorage());
        if (!live.has(key)) live.set(key, make(disks.get(key) as Storage));
        const cell = live.get(key) as object;
        return structuredClone(await dispatch(kind, cell, method, structuredClone(args)));
      },
      fetch: async () => new Response("not in this tab", { status: 501 }),
    }),
  });
  const keys = generateKeypair();
  const env = {
    RUNTIME: namespace("runtime", (s) => new RuntimeCell(s as never, env, catalog)),
    FRAGMENT: namespace("fragment", (s) => new FragmentCell(s as never, catalog, env.RUNTIME)),
    PROFILE: namespace("profile", (s) => new ProfileCell(s as never)),
    AUTH_PUBLIC_KEY: hex(keys.publicKey),
    AUTH_SECRET_KEY: hex(keys.secretKey),
    AUTH_DEV: "1", // the development issuer: sign in by name
  } as unknown as Env;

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

  return {
    login,
    api,
    /** Any request to the edge, with a user's token: `/runtimes/<user>/<name>/...`. */
    async request(path: string, body?: unknown, user = "alice") {
      const res = await fetch(path, { body, token: await login(user) });
      return { status: res.status, json: await res.json().catch(() => null) };
    },
    /** A subscriber connection to a runtime's view hub, as a page tab holds one. */
    async connect(runtime: string) {
      await api("runtime", runtime, "describe").catch(() => {}); // wake it
      const cell = live.get(`runtime:${runtime}`) as RuntimeCell;
      const admitted = cell.admit(await login(userOf(runtime)), runtime, "runtime");
      if ("error" in admitted) throw new Error(admitted.error);
      const channel = new MessageChannel();
      cell.connect("runtime", channel.port1 as never, admitted, () => channel.port1.close());
      return channel.port2 as never;
    },
    /** The host puts every object to sleep: only their storage is left. */
    async restart() {
      live.clear();
    },
    /** The objects awake now, as `<class>:<name>`. */
    awake: () => [...live.keys()],
  };
}
