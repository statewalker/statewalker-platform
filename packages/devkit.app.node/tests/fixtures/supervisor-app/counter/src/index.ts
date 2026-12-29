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
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";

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
    /** A dynamic worker without a network, given over RPC a request and a function that answers
     * for the network (what org.statewalker.build-astro does): what it read of both, and what its
     * own `fetch` did. */
    lent: async (ctx: Ctx) => {
      const worker = ctx.loader?.get("lent", () => ({
        compatibilityDate: "2026-11-01",
        mainModule: "lent.js",
        modules: {
          "lent.js": `import { WorkerEntrypoint } from "cloudflare:workers";
export default class extends WorkerEntrypoint {
  async read(request, registry) {
    const alone = await fetch("https://example.com/").then(() => "reached", () => "refused");
    const packages = await Promise.all(["a", "b"].map(async (p) => (await registry(p)).text()));
    return new Response([await request.text(), ...packages, alone].join(" "));
  }
}`,
        },
        globalOutbound: null,
      }));
      const its = worker?.getEntrypoint() as unknown as {
        read(request: Request, registry: (p: string) => Promise<Response>): Promise<Response>;
      };
      const request = new Request("http://sandbox/", { method: "POST", body: "project" });
      return (await its.read(request, async (p) => new Response(`package-${p}`))).text();
    },
    /** A dynamic worker that never yields, ended by its handle where the host can end one
     * (`ends`); then the same id, whose code is loaded anew. */
    stuck: async (ctx: Ctx) => {
      const load = (body: string) =>
        ctx.loader?.get("stuck", () => ({
          compatibilityDate: "2026-11-01",
          mainModule: "stuck.js",
          modules: { "stuck.js": `export default { fetch: () => { ${body} } };` },
        }));
      const worker = load("while (true) {}");
      if (!worker?.dispose) return { ends: false };
      const its = worker
        .getEntrypoint()
        .fetch("http://sandbox/")
        .then(
          () => "answered",
          () => "ended",
        );
      await new Promise((r) => setTimeout(r, 300));
      worker.dispose();
      const first = await its;
      const next = load('return new Response("anew")')?.getEntrypoint().fetch("http://sandbox/");
      return { ends: true, first, next: await (await next)?.text() };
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
  Stuck: commandToken(`${ID}/stuck`, {
    title: "Stuck",
    input: s.object(key),
    output: s.unknown(),
  }),
  Lent: commandToken(`${ID}/lent`, { title: "Lent", input: s.object(key), output: s.string() }),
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
    command(t.Stuck, async (ctx, { key }) => on(ctx, key).stuck()),
    command(t.Lent, async (ctx, { key }) => on(ctx, key).lent()),
  ],
});
