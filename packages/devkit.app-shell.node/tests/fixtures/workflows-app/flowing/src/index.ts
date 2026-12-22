// The runtime half of the test fragment (statewalker/statewalker-root#983), built apart from its
// server part as every fragment's is (it imports only its type): one command that calls
// its server methods by name, the jobs index as the caller sees it, and the runtime step `where`.
import {
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  Jobs,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import type { server } from "./server.js";

const ID = "org.example.flowing";

interface Flowing {
  call(method: string, args: unknown[], key?: string): Promise<unknown>;
}
const Flowing = adapterToken<Flowing>(`${ID}/flowing`);
type Methods = Record<string, (...args: unknown[]) => Promise<unknown>>;

export default defineFragment({
  id: ID,
  title: "Flowing",
  bindings: { loader: true },
  steps: { where: ({ job }) => `the runtime, for ${job.starter}` },
  contributes: [
    adapter<Flowing, typeof server>(Flowing, (f) => ({
      call: async (method, args, key) =>
        ((key === undefined ? f.server : f.instance(key).server) as unknown as Methods)[method]?.(
          ...args,
        ),
    })),
    command(
      commandToken(`${ID}/call`, {
        title: "Call",
        input: s.object({
          method: s.string(),
          args: s.array(s.unknown()),
          key: s.optional(s.string()),
        }),
        output: s.unknown(),
      }),
      async (ctx, { method, args, key }) =>
        (await ctx.get(Flowing).call(method, args, key)) ?? null,
    ),
    command(
      commandToken(`${ID}/job`, {
        title: "Job",
        input: s.object({ id: s.string(), cancel: s.optional(s.boolean()) }),
        output: s.unknown(),
      }),
      async (ctx, { id, cancel }) => {
        const who = ctx.caller ? { caller: ctx.caller } : {};
        return cancel ? ctx.get(Jobs).cancel(id, who) : ctx.get(Jobs).get(id, who);
      },
    ),
  ],
});
