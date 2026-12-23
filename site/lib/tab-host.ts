// The platform's app runtime in this tab, on CellB. These are the platform's own cells
// (core.host) as the three Durable Object classes every host runs (AppRuntimeDO,
// FragmentDO, ProfileDO), held by CellB's runtime in this page (createCellRuntime), each with its
// own SQLite database: sqlite-wasm, in memory. Requests go through the platform's one edge
// (core.host/edge), as on every host. This is core.host.node's in-process host (localHost), with
// sqlite-wasm in place of node:sqlite and without its files and alarms bookkeeping. As there, the
// Worker's configuration declares the catalog's Workflows,
// which CellB runs on workerd's engine (createProjectRuntime), so a fragment's jobs run here too.
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import {
  createProjectRuntime,
  DurableObject,
  type DurableObjectStub,
  loadProjectBindings,
  runInDurableObject,
  type WranglerConfig,
  wasmMemoryOpener,
} from "@statewalker/cellb";
import {
  apiPath,
  dispatch,
  type Env,
  FragmentCell,
  fragmentWorkflowClasses,
  type Kind,
  ProfileCell,
  RuntimeCell,
  workflowBindings,
} from "@statewalker/core.host";
import { edge } from "@statewalker/core.host/edge";
import { type Catalog, failureOf, workflowsOf } from "@statewalker/core.sdk";
import { hex } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { catalog as templateCatalog } from "../../apps/template/catalog.ts";

const BINDINGS = {
  runtime: { binding: "RUNTIME", className: "AppRuntimeDO" },
  fragment: { binding: "FRAGMENT", className: "FragmentDO" },
  profile: { binding: "PROFILE", className: "ProfileDO" },
} as const;

type Ctx = { id: { name?: string; toString(): string }; storage: never };

type Sqlite = Parameters<typeof wasmMemoryOpener>[0];
let sqlite: Promise<Sqlite> | undefined;

/** What a reader sees when the platform cannot start in their browser. */
export const START_FAILED =
  "The platform could not start in this browser. Reload the page, or try another browser.";

/** SQLite's WebAssembly, loaded once; a failed load is forgotten, so another try loads it again. */
async function loadSqlite(): Promise<Sqlite> {
  sqlite ??= sqlite3InitModule() as never;
  try {
    return await sqlite;
  } catch (cause) {
    sqlite = undefined;
    throw new Error(`${START_FAILED} (SQLite did not load.)`, { cause });
  }
}

/** Starts the host over `catalog` (by default the template application's). */
export async function startTabHost({ catalog = templateCatalog }: { catalog?: Catalog } = {}) {
  const sql = await loadSqlite();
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
    cell = new FragmentCell(this.woke(), catalog, this.env.RUNTIME, undefined, {
      workflows: workflowBindings(catalog, this.env),
    });
  }
  class ProfileDO extends Cell {
    kind = "profile" as const;
    cell = new ProfileCell(this.woke());
  }

  const keys = generateKeypair();
  const workflows = workflowsOf(catalog);
  // the Worker's configuration, as an application's wrangler.jsonc would hold it
  const config: WranglerConfig = {
    name: "tab",
    compatibility_date: "2026-11-01",
    vars: {
      AUTH_PUBLIC_KEY: hex(keys.publicKey),
      AUTH_SECRET_KEY: hex(keys.secretKey),
      AUTH_DEV: "1", // the development issuer: sign in by name
    },
    durable_objects: {
      bindings: Object.values(BINDINGS).map(({ binding, className }) => ({
        name: binding,
        class_name: className,
      })),
    },
    workflows: workflows.map((w) => ({
      binding: w.binding,
      name: w.workflow,
      class_name: w.className,
    })),
  };
  const project = createProjectRuntime(
    config,
    {
      default: { fetch: (request: Request, env: Env) => edge(request, env) },
      AppRuntimeDO,
      FragmentDO,
      ProfileDO,
      // one class per Workflow of the catalog, each running its fragment's class
      ...fragmentWorkflowClasses(
        catalog,
        class {
          constructor(
            readonly ctx: unknown,
            readonly env: Env,
          ) {}
        },
        (env: Env) => env.FRAGMENT,
      ),
    } as never,
    {
      openSql: wasmMemoryOpener(sql),
      files: new MemFilesApi(),
      bindings: await loadProjectBindings(config),
      // the objects stay until `restart()`; their databases are in memory, so they stay open
      hibernateAfterMs: false,
    } as never,
  );
  if (project.unsupported.length)
    throw new Error(`CellB does not run: ${project.unsupported.join("; ")}`);
  const runtime = project.runtime;
  const env = runtime.env as unknown as Env;
  // the tab host binds no archive store (STORE): the in-browser demo runs the compiled-in catalog
  const stubOf = (kind: keyof typeof BINDINGS, name: string) =>
    (
      env[BINDINGS[kind].binding] as unknown as { getByName(n: string): DurableObjectStub }
    ).getByName(name);

  /** A request to the edge, as a page or an agent sends it over HTTP. */
  const fetch = (
    path: string,
    init: { body?: unknown; token?: string; headers?: Record<string, string> } = {},
  ) => {
    const headers: Record<string, string> = { ...init.headers };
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
    const reply = (await res.json()) as { value?: unknown; error?: unknown };
    if (reply.error)
      throw failureOf(reply, res.status, method === "run" ? String(args[0]) : method);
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
    async request(path: string, body?: unknown, user = "alice", headers?: Record<string, string>) {
      const res = await fetch(path, {
        body,
        token: await login(user),
        ...(headers ? { headers } : {}),
      });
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
