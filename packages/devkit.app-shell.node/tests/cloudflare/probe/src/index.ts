// The runtime half of the measured fragment (statewalker/statewalker-root#984): one command that
// calls its server methods by name, on its main instance or the one keyed `key`.
import {
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import type { server } from "./server.js";

const ID = "org.example.probe";

interface Probe {
  call(method: string, args: unknown[], key?: string): Promise<unknown>;
}
const Probe = adapterToken<Probe>(`${ID}/probe`);
type Methods = Record<string, (...args: unknown[]) => Promise<unknown>>;

export default defineFragment({
  id: ID,
  title: "Probe",
  bindings: { loader: true },
  contributes: [
    adapter<Probe, typeof server>(Probe, (f) => ({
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
      async (ctx, { method, args, key }) => (await ctx.get(Probe).call(method, args, key)) ?? null,
    ),
  ],
});
