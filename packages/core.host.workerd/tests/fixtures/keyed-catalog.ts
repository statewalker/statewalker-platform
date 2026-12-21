// A fragment with keyed instances (statewalker/statewalker-root#954; core.kernel instances.ts), for
// tests/keyed-instances.test.ts on workerd: it stores per key, relays from one instance to
// another, lists the registered keys and arms an alarm that records the key it fired for.

import {
  type Application,
  adapter,
  adapterToken,
  type Ctx as CallCtx,
  command,
  commandToken,
  defineFragment,
  defineServer,
  newCatalog,
  type Remote,
  type ServerContext,
  type ServerInstances,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";

export const KEYED = "org.example.keyed";

/** What each instance stores: values by name (`v/<name>`). */
const state = { v: s.map(s.unknown()) };
type Ctx = ServerContext<typeof state>;

type Put = (ctx: Ctx, name: string, value: unknown) => string | null;

const server = defineServer(
  {
    put: ((ctx, name, value) => {
      ctx.state.map("v").put(name, value);
      return ctx.key ?? null;
    }) as Put,
    get: (ctx: Ctx, name: string) => ctx.state.map("v").get(name) ?? null,
    relay: (ctx: Ctx, target: string | null, name: string, value: unknown) => {
      const instances = ctx.instances as ServerInstances<{ put: Put }>;
      return target === null
        ? instances.main.put(name, value)
        : instances.get(target).put(name, value);
    },
    keys: (ctx: Ctx) => ctx.instances.keys(),
    arm: (ctx: Ctx, at: number) => ctx.alarm.set(at),
    alarm: (ctx: Ctx) => {
      ctx.state.map("v").put("fired", ctx.key ?? "main");
    },
  },
  { state },
);

type Args = { key?: string };
export const keyedTokens = {
  Put: commandToken(`${KEYED}/put`, {
    title: "Put",
    input: s.json<Args & { name: string; value: unknown }>({ type: "object" }),
    output: s.json<string | null>({}),
  }),
  Get: commandToken(`${KEYED}/get`, {
    title: "Get",
    input: s.json<Args & { name: string }>({ type: "object" }),
  }),
  Relay: commandToken(`${KEYED}/relay`, {
    title: "Relay",
    input: s.json<Args & { target: string | null; name: string; value: unknown }>({
      type: "object",
    }),
    output: s.json<null>({}),
  }),
  Keys: commandToken(`${KEYED}/keys`, {
    title: "Keys",
    input: s.json<Args>({ type: "object" }),
    output: s.json<string[]>({}),
  }),
  Arm: commandToken(`${KEYED}/arm`, {
    title: "Arm",
    input: s.json<Args & { at: number }>({ type: "object" }),
    output: s.json<null>({}),
  }),
};

/** The fragment's gateway: its main instance, or the one keyed `key`. */
interface KeyedApi {
  on(key?: string): Remote<typeof server>;
}
const Keyed = adapterToken<KeyedApi>(`${KEYED}/instances`);
const on = (ctx: CallCtx, key?: string) => ctx.get(Keyed).on(key);
const t = keyedTokens;

const keyed = defineFragment({
  id: KEYED,
  server,
  contributes: [
    adapter<KeyedApi, typeof server>(Keyed, (f) => ({
      on: (key) => (key === undefined ? f.server : f.instance(key).server),
    })),
    command(t.Put, async (ctx, { key, name, value }) => on(ctx, key).put(name, value)),
    command(t.Get, async (ctx, { key, name }) => on(ctx, key).get(name)),
    command(t.Relay, async (ctx, { key, target, name, value }) => {
      await on(ctx, key).relay(target, name, value);
      return null;
    }),
    command(t.Keys, async (ctx, { key }) => on(ctx, key).keys()),
    command(t.Arm, async (ctx, { key, at }) => {
      await on(ctx, key).arm(at);
      return null;
    }),
  ],
});

export const keyedApp: Application = {
  id: "org.example.app.keyed",
  version: "1.0.0",
  fragments: [KEYED],
};
export const keyedCatalog = newCatalog([keyedApp], [keyed]);
