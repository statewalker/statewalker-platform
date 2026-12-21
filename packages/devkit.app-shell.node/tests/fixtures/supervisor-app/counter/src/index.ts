// A fragment for tests/fragment-supervisor.test.ts (statewalker/statewalker-root#981): a counter
// per instance (keyed or not), an alarm that records the key it fired for, the version of the code
// that runs (the test builds its archives with "v1" and "v2" in place of "compiled"), what the
// server half's env holds, and a Worker Loader it declares (`bindings.loader`).
import {
  adapter,
  adapterToken,
  type Ctx as CallCtx,
  command,
  commandToken,
  defineFragment,
  defineServer,
  type Remote,
  type ServerContext,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";

export const ID = "org.example.supervised";
const VERSION = "compiled";

const state = { count: s.number(), fired: s.string() };
type Ctx = ServerContext<typeof state>;

const server = defineServer(
  {
    inc: (ctx: Ctx) => {
      const n = (ctx.state.get("count") ?? 0) + 1;
      ctx.state.put("count", n);
      return n;
    },
    get: (ctx: Ctx) => ctx.state.get("count") ?? 0,
    version: () => VERSION,
    arm: (ctx: Ctx, at: number) => ctx.alarm.set(at),
    fired: (ctx: Ctx) => ctx.state.get("fired") ?? null,
    alarm: (ctx: Ctx) => {
      ctx.state.put("fired", ctx.key ?? "main");
    },
    /** The names in the env of the Worker that runs this code, and its `SECRET`. */
    env: async () => {
      const specifier = "cloudflare:workers";
      const { env } = (await import(/* @vite-ignore */ specifier)) as {
        env?: Record<string, unknown>;
      };
      return { names: Object.keys(env ?? {}).sort(), secret: env?.SECRET ?? null };
    },
    /** A dynamic worker of its own, through its `ctx.loader`. */
    sandbox: async (ctx: Ctx) => {
      const worker = ctx.loader?.get("hello", () => ({
        compatibilityDate: "2026-11-01",
        mainModule: "hello.js",
        modules: {
          "hello.js": `export default { fetch: () => new Response("hello from a sandbox") };`,
        },
      }));
      return worker ? (await worker.getEntrypoint().fetch("http://sandbox/")).text() : null;
    },
  },
  { state },
);

const key = { key: s.optional(s.string()) };
export const counterTokens = {
  Inc: commandToken(`${ID}/inc`, { title: "Inc", input: s.object(key), output: s.number() }),
  Get: commandToken(`${ID}/get`, { title: "Get", input: s.object(key), output: s.number() }),
  Version: commandToken(`${ID}/version`, {
    title: "Version",
    input: s.object(key),
    output: s.string(),
  }),
  Arm: commandToken(`${ID}/arm`, {
    title: "Arm",
    input: s.object({ ...key, at: s.number() }),
    output: s.null(),
  }),
  Fired: commandToken(`${ID}/fired`, {
    title: "Fired",
    input: s.object(key),
    output: s.nullable(s.string()),
  }),
  Env: commandToken(`${ID}/env`, {
    title: "Env",
    input: s.object(key),
    output: s.object({ names: s.array(s.string()), secret: s.unknown() }),
  }),
  Sandbox: commandToken(`${ID}/sandbox`, {
    title: "Sandbox",
    input: s.object(key),
    output: s.nullable(s.string()),
  }),
};

/** The fragment's gateway: its main instance, or the one keyed `key`. */
interface Counters {
  on(key?: string): Remote<typeof server>;
}
const Counters = adapterToken<Counters>(`${ID}/counters`);
const on = (ctx: CallCtx, key?: string) => ctx.get(Counters).on(key);

const t = counterTokens;
export default defineFragment({
  id: ID,
  server,
  bindings: { loader: true },
  contributes: [
    adapter<Counters, typeof server>(Counters, (f) => ({
      on: (key) => (key === undefined ? f.server : f.instance(key).server),
    })),
    command(t.Inc, async (ctx, { key }) => on(ctx, key).inc()),
    command(t.Get, async (ctx, { key }) => on(ctx, key).get()),
    command(t.Version, async (ctx, { key }) => on(ctx, key).version()),
    command(t.Arm, async (ctx, { key, at }) => {
      await on(ctx, key).arm(at);
      return null;
    }),
    command(t.Fired, async (ctx, { key }) => on(ctx, key).fired()),
    command(t.Env, async (ctx, { key }) => on(ctx, key).env()),
    command(t.Sandbox, async (ctx, { key }) => on(ctx, key).sandbox()),
  ],
});
