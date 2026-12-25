// A test fragment declaring a Durable Object class (statewalker/statewalker-root#940): its command
// `hit` counts in the object named by its argument, through `ctx.objects.COUNTER`; a host that runs
// no Worker (plain Node) gives it none, and the command says so.
import {
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  forward,
  via,
} from "@statewalker/core.sdk";

import { s } from "@statewalker/core.sdk/schema";
export const ID = "org.example.objects";
export const Hit = commandToken(`${ID}/hit`, {
  title: "Hit",
  access: "read",
  input: s.json<{ name: string }>({
    type: "object",
    properties: { name: { type: "string" } },
    required: ["name"],
  }),
  output: s.json<{ n: number; own: boolean } | "unavailable">({}),
});

const server = defineServer({
  async hit(ctx, name: string) {
    const ns = ctx.objects?.COUNTER;
    if (!ns) return "unavailable" as const;
    const stub = ns.get(ns.idFromName(name)) as { fetch(url: string): Promise<Response> };
    return (await (await stub.fetch("http://counter/")).json()) as { n: number; own: boolean };
  },
});

const Counters = adapterToken<{
  hit(name: string): Promise<{ n: number; own: boolean } | "unavailable">;
}>(`${ID}/counters`);

export default defineFragment({
  id: ID,
  title: "Objects",
  bindings: {
    objects: [
      {
        name: "COUNTER",
        // read by the build alone: a Worker's modules may have no address (workerd's compat dates)
        module: import.meta.url
          ? new URL("./counter.ts", import.meta.url).pathname
          : "./counter.ts",
        export: "Counter",
      },
    ],
  },
  server,
  contributes: [
    adapter(Counters, forward("hit")),
    command(Hit, via(Counters, "hit"), { title: "Hit a counter", args: ({ name }) => [name] }),
  ],
});
