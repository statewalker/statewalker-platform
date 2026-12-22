// A Durable Object class a fragment declares (statewalker/statewalker-root#940): a counter kept in
// its storage, which also says whether the Worker's env holds its own binding. It imports
// `cloudflare:workers`, so only a host that runs the application's Worker loads it.
import { DurableObject } from "cloudflare:workers";

export class Counter extends DurableObject<Record<string, unknown>> {
  async fetch(): Promise<Response> {
    const n = ((await this.ctx.storage.get<number>("n")) ?? 0) + 1;
    await this.ctx.storage.put("n", n);
    const own = "OBJECT__ORG_EXAMPLE_OBJECTS__COUNTER" in this.env;
    return Response.json({ n, own });
  }
}
