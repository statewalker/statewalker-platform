// The hello fragment's adapter: a thin gateway to its server half. Views and commands use it and
// never the server; it announces each change as the typed `GreetingsChanged`, which views declare
// they reload on (views.ts `on`). A greeting the server half counts by itself (a greeting later's
// Workflow) reaches the runtime as the instance's event, relayed here as the same change.

import { provide, type Workspace } from "@statewalker/core.kernel";
import { Greeter, GreetingsChanged } from "./api.js";
import { GREETED, type Greeted, type Link } from "./server.js";

export const adapters = (f: Link) => [
  provide(Greeter, {
    level: "workspace",
    create: (workspace) => ({
      greetings: () => f.server.greetings(),
      greet: async (name) => {
        const count = await f.server.greet(name);
        // the server half's own event says it too; the hub reloads once per turn either way
        workspace.publish(GreetingsChanged, { count, last: name });
        return count;
      },
    }),
  }),
];

/** Relays the server half's `greeted` events (a Workflow's greeting) as `GreetingsChanged`. */
export const relayChanges = (workspace: Workspace, f: Link) =>
  f.on((event) => {
    const e = event as Partial<Greeted>;
    if (e?.type !== GREETED) return;
    workspace.publish(GreetingsChanged, { count: Number(e.count), last: String(e.last) });
  });
