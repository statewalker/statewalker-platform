// A fragment with keyed instances (statewalker/statewalker-root#954; core.kernel instances.ts), for
// tests/keyed-instances.test.ts on workerd: it stores per key, relays from one instance to
// another, lists the registered keys and arms an alarm that records the key it fired for.

import {
  type Application,
  command,
  commandToken,
  defineFragment,
  defineServer,
  type FragmentLink,
  newCatalog,
  type ServerContext,
  type ServerInstances,
} from "@statewalker/core.kernel";

export const KEYED = "org.example.keyed";

type Put = (ctx: ServerContext, name: string, value: unknown) => string | null;

const server = defineServer({
  put: ((ctx, name, value) => {
    ctx.kv.put(`v/${name}`, value);
    return ctx.key ?? null;
  }) as Put,
  get: (ctx, name: string) => ctx.kv.get(`v/${name}`) ?? null,
  relay: (ctx, target: string | null, name: string, value: unknown) => {
    const instances = ctx.instances as ServerInstances<{ put: Put }>;
    return target === null
      ? instances.main.put(name, value)
      : instances.get(target).put(name, value);
  },
  keys: (ctx) => ctx.instances.keys(),
  arm: (ctx, at: number) => ctx.alarm.set(at),
  alarm: (ctx) => {
    ctx.kv.put("v/fired", ctx.key ?? "main");
  },
});

type Args = { key?: string };
export const keyedTokens = {
  Put: commandToken<Args & { name: string; value: unknown }, string | null>(`${KEYED}/put`),
  Get: commandToken<Args & { name: string }, unknown>(`${KEYED}/get`),
  Relay: commandToken<Args & { target: string | null; name: string; value: unknown }, null>(
    `${KEYED}/relay`,
  ),
  Keys: commandToken<Args, string[]>(`${KEYED}/keys`),
  Arm: commandToken<Args & { at: number }, null>(`${KEYED}/arm`),
};

const keyed = defineFragment({
  id: KEYED,
  version: "1.0.0",
  server,
  contributes: (f: FragmentLink<typeof server>) => {
    const on = (key?: string) => (key === undefined ? f.server : f.instance(key).server);
    const t = keyedTokens;
    return [
      command(t.Put, async (_s, { key, name, value }) => on(key).put(name, value)),
      command(t.Get, async (_s, { key, name }) => on(key).get(name)),
      command(t.Relay, async (_s, { key, target, name, value }) => {
        await on(key).relay(target, name, value);
        return null;
      }),
      command(t.Keys, async (_s, { key }) => on(key).keys()),
      command(t.Arm, async (_s, { key, at }) => {
        await on(key).arm(at);
        return null;
      }),
    ];
  },
});

export const keyedApp: Application = {
  id: "org.example.app.keyed",
  version: "1.0.0",
  fragments: [KEYED],
};
export const keyedCatalog = newCatalog([keyedApp], [keyed]);
