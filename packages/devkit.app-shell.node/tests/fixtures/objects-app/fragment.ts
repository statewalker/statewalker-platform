// A test fragment declaring a Durable Object class (statewalker/statewalker-root#940): its command
// `hit` counts in the object named by its argument, through `ctx.objects.COUNTER`; a host that runs
// no Worker (plain Node) gives it none, and the command says so.
import {
  command,
  commandToken,
  defineFragment,
  defineServer,
  type FragmentLink,
} from "@statewalker/core.kernel";

export const ID = "org.example.objects";
export const Hit = commandToken<{ name: string }, { n: number; own: boolean } | "unavailable">(
  `${ID}/hit`,
  {
    access: "read",
    input: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
  },
);

const server = defineServer({
  async hit(ctx, name: string) {
    const ns = ctx.objects?.COUNTER;
    if (!ns) return "unavailable" as const;
    const stub = ns.get(ns.idFromName(name)) as { fetch(url: string): Promise<Response> };
    return (await (await stub.fetch("http://counter/")).json()) as { n: number; own: boolean };
  },
});

export default defineFragment({
  id: ID,
  version: "0.0.0",
  title: "Objects",
  bindings: {
    objects: [
      {
        name: "COUNTER",
        module: new URL("./counter.ts", import.meta.url).pathname,
        export: "Counter",
      },
    ],
  },
  server,
  contributes: (f: FragmentLink<typeof server>) => [
    command(Hit, async (_scope, { name }) => f.server.hit(String(name)), "Hit a counter"),
  ],
});
