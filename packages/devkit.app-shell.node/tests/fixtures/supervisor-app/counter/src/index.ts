// A fragment for tests/fragment-supervisor.test.ts (statewalker/statewalker-root#981): a counter
// per instance (keyed or not), an alarm that records the key it fired for, the version of the code
// that runs (the test builds its archives with "v1" and "v2" in place of "compiled"), what the
// server half's env holds, and a Worker Loader it declares (`bindings.loader`).
import {
  command,
  commandToken,
  defineFragment,
  defineServer,
  type FragmentLink,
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

type Args = { key?: string };
export const counterTokens = {
  Inc: commandToken<Args, number>(`${ID}/inc`),
  Get: commandToken<Args, number>(`${ID}/get`),
  Version: commandToken<Args, string>(`${ID}/version`),
  Arm: commandToken<Args & { at: number }, null>(`${ID}/arm`),
  Fired: commandToken<Args, string | null>(`${ID}/fired`),
  Env: commandToken<Args, { names: string[]; secret: unknown }>(`${ID}/env`),
  Sandbox: commandToken<Args, string | null>(`${ID}/sandbox`),
};

export default defineFragment({
  id: ID,
  version: "1.0.0",
  server,
  bindings: { loader: true },
  contributes: (f: FragmentLink<typeof server>) => {
    const on = (key?: string) => (key === undefined ? f.server : f.instance(key).server);
    const t = counterTokens;
    return [
      command(t.Inc, async (_s, { key }) => on(key).inc()),
      command(t.Get, async (_s, { key }) => on(key).get()),
      command(t.Version, async (_s, { key }) => on(key).version()),
      command(t.Arm, async (_s, { key, at }) => {
        await on(key).arm(at);
        return null;
      }),
      command(t.Fired, async (_s, { key }) => on(key).fired()),
      command(t.Env, async (_s, { key }) => on(key).env()),
      command(t.Sandbox, async (_s, { key }) => on(key).sandbox()),
    ];
  },
});
