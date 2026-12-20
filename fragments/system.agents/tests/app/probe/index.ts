// A probe fragment for the agents test application (statewalker/statewalker-root#941): commands
// exposed to agents at each access level, a run hook, an agent plugin and a view's context. What it
// saw is kept in the runtime and read through `ProbeLog` (not exposed to agents).
import { command, commandToken, defineFragment, provide } from "@statewalker/core.kernel";
import {
  AgentContext,
  AgentPlugin,
  AgentRunHooks,
  chatView,
} from "@statewalker/fragment.assistant/api";

export const PROBE = "org.example.probe";
export const PLUGIN_RULE = "PROBE-PLUGIN: answer as the probe asks.";
export const CONTEXT = "PROBE-CONTEXT of the chat";

const OBJECT = { type: "object" as const, properties: {}, additionalProperties: false };

/** Who runs it: the member, as their agent. A read. */
export const Whoami = commandToken<Record<string, never>, { user: string; agent?: string }>(
  `${PROBE}/whoami`,
  { access: "read", expose: ["agent"], input: OBJECT },
);
/** Counts a charge. A write: the default policy asks. */
export const Charge = commandToken<{ amount: number }, { charges: number }>(`${PROBE}/charge`, {
  access: "write",
  expose: ["agent"],
  input: {
    type: "object",
    properties: { amount: { type: "number" } },
    required: ["amount"],
    additionalProperties: false,
  },
});
/** An admin's: the default policy blocks it. */
export const Wipe = commandToken<Record<string, never>, { wiped: true }>(`${PROBE}/wipe`, {
  access: "admin",
  expose: ["agent"],
  input: OBJECT,
});
/** What the probe saw. */
export const ProbeLog = commandToken<
  Record<string, never>,
  { runs: { text: string; user?: string }[]; charges: number; wipes: number }
>(`${PROBE}/log`, { access: "read" });

const seen = { runs: [] as { text: string; user?: string }[], charges: 0, wipes: 0 };

export default defineFragment({
  id: PROBE,
  version: "1.0.0",
  title: "Probe",
  contributes: () => [
    command(Whoami, async (scope) => {
      const { user, agent } = scope.runtime.principal({ caller: scope.caller });
      return { user, ...(agent ? { agent } : {}) };
    }),
    command(Charge, async () => ({ charges: ++seen.charges })),
    command(Wipe, async () => {
      seen.wipes += 1;
      return { wiped: true as const };
    }),
    command(ProbeLog, async () => seen),
    provide(AgentRunHooks, {
      level: "workspace",
      create: () => ({
        async before(run) {
          seen.runs.push(run);
        },
      }),
    }),
    provide(AgentPlugin, {
      level: "workspace",
      create: () => ({ name: "probe", instructions: PLUGIN_RULE }),
    }),
    provide(AgentContext, {
      level: "workspace",
      create: () => ({
        view: chatView("alice"),
        description: "alice's chat",
        describe: async () => CONTEXT,
      }),
    }),
  ],
});
