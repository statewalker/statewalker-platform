// A probe fragment for the agents test application (statewalker/statewalker-root#941): commands
// exposed to agents at each access level, a run hook, an agent plugin and a view's context. What it
// saw is kept in the runtime and read through `ProbeLog` (not exposed to agents).
import { command, commandToken, defineFragment, provide, SENDS_OUT } from "@statewalker/core.sdk";
import { agentOf } from "@statewalker/core.sdk/access";
import { s } from "@statewalker/core.sdk/schema";
import { AgentContext, AgentPlugin, AgentRunHooks } from "@statewalker/fragment.assistant/api";
export const PROBE = "org.example.probe";
export const PLUGIN_RULE = "PROBE-PLUGIN: answer as the probe asks.";
export const CONTEXT = "PROBE-CONTEXT of the chat";

const OBJECT = { type: "object" as const, properties: {}, additionalProperties: false };

/** Who runs it: the member, as their agent, by its name alone. A read. */
export const Whoami = commandToken(`${PROBE}/whoami`, {
  title: "Whoami",
  access: "read",
  expose: ["agent"],
  input: s.json<Record<string, never>>(OBJECT),
  output: s.json<{ user: string; agent?: string }>({ type: "object" }),
});
/** Counts a charge. A write: the default policy asks. */
export const Charge = commandToken(`${PROBE}/charge`, {
  title: "Charge",
  access: "write",
  expose: ["agent"],
  input: s.json<{ amount: number }>({
    type: "object",
    properties: { amount: { type: "number" } },
    required: ["amount"],
    additionalProperties: false,
  }),
  output: s.json<{ charges: number }>({ type: "object" }),
});
/** An admin's: the default policy blocks it. */
export const Wipe = commandToken(`${PROBE}/wipe`, {
  title: "Wipe",
  access: "admin",
  expose: ["agent"],
  input: s.json<Record<string, never>>(OBJECT),
  output: s.json<{ wiped: true }>({ type: "object" }),
});
/** Echoes a URI it is given: the runtime entry's checks hold for an agent's call too (a URI the
 * agent may not see is not found). A read. */
export const Echo = commandToken(`${PROBE}/echo`, {
  title: "Echo",
  access: "read",
  expose: ["agent"],
  input: s.json<{ uri: string }>({
    type: "object",
    properties: { uri: { type: "string" } },
    required: ["uri"],
    additionalProperties: false,
  }),
  output: s.json<{ uri: string }>({ type: "object" }),
});
/** What may leave the application, though it only reads: asked about once its conversation read
 * restricted data. */
export const Share = commandToken(`${PROBE}/share`, {
  title: "Share",
  access: "read",
  tags: [SENDS_OUT],
  expose: ["agent"],
  input: s.json<{ text: string }>({
    type: "object",
    properties: { text: { type: "string" } },
    required: ["text"],
    additionalProperties: false,
  }),
  output: s.json<{ shared: string }>({ type: "object" }),
});
/** Makes the run hook refuse (a checkpoint that fails) or not. Not exposed to agents. */
export const RefuseRuns = commandToken(`${PROBE}/refuse-runs`, {
  title: "Refuse runs",
  access: "write",
  input: s.json<{ refuse: boolean }>({ type: "object" }),
  output: s.json<{ refuse: boolean }>({ type: "object" }),
});
/** What the probe saw. */
export const ProbeLog = commandToken(`${PROBE}/log`, {
  title: "Log",
  access: "read",
  input: s.json<Record<string, never>>({ type: "object" }),
  output: s.json<{ runs: { text: string; user?: string }[]; charges: number; wipes: number }>({
    type: "object",
  }),
});

const seen = { runs: [] as { text: string; user?: string }[], charges: 0, wipes: 0 };
let refuse = false;

export default defineFragment({
  id: PROBE,
  title: "Probe",
  contributes: [
    command(Whoami, async (scope) => {
      const { user, agent } = scope.runtime.principal({ caller: scope.caller });
      return { user, ...(agent ? { agent: agentOf(agent).name } : {}) };
    }),
    command(Charge, async () => ({ charges: ++seen.charges })),
    command(Share, async (_, { text }) => ({ shared: text })),
    command(Wipe, async () => {
      seen.wipes += 1;
      return { wiped: true as const };
    }),
    command(ProbeLog, async () => seen),
    command(Echo, async (_scope, { uri }) => ({ uri })),
    command(RefuseRuns, async (_scope, { refuse: on }) => {
      refuse = on === true;
      return { refuse };
    }),
    provide(AgentRunHooks, {
      level: "workspace",
      create: () => ({
        async before(run) {
          // not the run's caller: a token stays out of what a command answers
          seen.runs.push({ text: run.text, ...(run.user ? { user: run.user } : {}) });
          if (refuse) throw new Error("PROBE: no checkpoint");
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
        view: "workbench",
        description: "the page",
        describe: async () => CONTEXT,
      }),
    }),
  ],
});
