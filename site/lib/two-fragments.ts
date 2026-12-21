// Two fragments and the platform's model, with nothing else: no host, no Durable Object. The
// greeter fragment provides an adapter; the welcome fragment requires it, keeps a count in its
// server half and offers a command. The Elements page runs this in the reader's tab.
import {
  type AnyFragment,
  adapterToken,
  type CommandScope,
  checkRequires,
  command,
  commandToken,
  contribute,
  defineFragment,
  defineServer,
  type Kv,
  newCatalog,
  openState,
  provide,
  Registry,
  type RuntimeApi,
  type ServerContext,
  stateDeclarationOf,
  validate,
  Workspace,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";

// --- the greeter fragment: its contract (api.ts) and the fragment ---

export interface Greeter {
  greet(name: string): string;
}
export const Greeter = adapterToken<Greeter>("org.example.greeter/api");

export const greeter = defineFragment({
  id: "org.example.greeter",
  version: "1.0.0",
  contributes: () => [
    provide(Greeter, { level: "workspace", create: () => ({ greet: (n) => `Hello, ${n}!` }) }),
  ],
});

// --- the welcome fragment: a command for people, agents and MCP, a server half with a count ---

export const Welcome = commandToken<{ name: string }, { message: string; count: number }>(
  "org.example.welcome/welcome",
  {
    expose: ["agent", "mcp"],
    input: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
      additionalProperties: false,
    },
  },
);

// What the server half stores: the count, kept in the fragment's instance (its own Durable Object).
const state = { count: s.integer({ default: 0 }) };
type Ctx = ServerContext<typeof state>;

const server = defineServer(
  {
    bump: ({ state }: Ctx) => {
      const n = state.get("count") + 1;
      state.put("count", n);
      return n;
    },
  },
  { state },
);

export const welcome = defineFragment({
  id: "org.example.welcome",
  version: "1.0.0",
  requires: [Greeter],
  server,
  contributes: (f) => [
    command(
      Welcome,
      async ({ workspace }, { name }) => ({
        message: workspace.require(Greeter).greet(name),
        count: await f.server.bump(),
      }),
      "Welcome",
    ),
  ],
});

// --- what the app runtime does with them, reduced to the model ---

/** An in-memory stand-in for an instance's storage. */
function memoryKv(): Kv {
  const rows = new Map<string, unknown>();
  return {
    get: <T>(key: string) => rows.get(key) as T | undefined,
    put: (key, value) => void rows.set(key, structuredClone(value)),
    delete: (key) => void rows.delete(key),
    list: (prefix = "") => [...rows].filter(([k]) => k.startsWith(prefix)).sort(),
  };
}

/**
 * Assembles a runtime from `fragments`: one registry, one workspace, every fragment's
 * contributions, and a server link per fragment (here a direct call over an in-memory kv; on a
 * host, an RPC call to the fragment's instance). Throws when a required token has no provider.
 */
export function assemble(fragments: AnyFragment[]) {
  const catalog = newCatalog([], fragments);
  const storage = new Map<string, Kv>();
  const link = (id: string) => async (method: string, args: unknown[]) => {
    const kv = storage.get(id) ?? memoryKv();
    storage.set(id, kv);
    const server = catalog.fragments.get(id)?.server;
    const run = server?.[method];
    if (!run) throw new Error(`${id} has no server method ${method}`);
    // its declared state over the instance's storage, as a host opens it
    const state = openState(kv, stateDeclarationOf(server), validate);
    const ctx = { state, appRuntime: "demo/tab", envelope: { appRuntime: "demo/tab" } };
    return structuredClone(await run(ctx as unknown as ServerContext, ...structuredClone(args)));
  };
  const registry = new Registry();
  const workspace = new Workspace({ id: "demo/tab", registry });
  const runtime = {
    run: async (token, args) => registry.command(token.id)?.run(args),
  } as Partial<RuntimeApi> as RuntimeApi;
  const scope: CommandScope = { workspace, runtime };
  for (const f of fragments) contribute(registry, f, link(f.id), scope);
  checkRequires(registry, fragments);
  return { registry, workspace, runtime };
}
