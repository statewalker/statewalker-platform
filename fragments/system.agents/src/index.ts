// The agents core fragment (statewalker/statewalker-root#940; ADR platform-ai-on-statewalker-ai):
// statewalker-ai's agent harness in the application's own deployment. Its six Durable Object
// classes are declared here by their module (objects.ts, which only the Worker imports) and bound
// by the host; the embedding host (host.ts) gives them the runtime's members, its files under the
// path rules for agents, and the owner's model and key; the `Agents` adapter (agents.ts) runs a
// member's turns through the fragment's instance (server.ts); the `Model` adapter (model.ts) sends
// one-shot requests of the owner's model through the harness's model gateway, in the fragment's instance
// (gateway.ts), for fragments running their own loop (statewalker/statewalker-root#944). On a host that binds no class
// (plain Node) the status says "unavailable" and every send does; `Model` works there too.

import {
  adapter,
  command,
  defineFragment,
  Settings as SettingsApi,
  setting,
  settingsGroup,
  Vault,
} from "@statewalker/core.sdk";
import { agents } from "./agents.js";
import {
  Agents,
  type AgentsApi,
  ClearProviderKey,
  GetAgentsStatus,
  ID,
  MODEL_SETTINGS,
  Model,
  type ModelApi,
  OBJECT_NAMES,
  SetProviderKey,
  VAULT_KEY,
} from "./api.js";
import { answers } from "./host.js";
import { model } from "./model.js";
import type { Settings, server } from "./server.js";

/** The harness's class behind each local name, as `@statewalker/ai-host-do` names it. */
const EXPORTS: Record<(typeof OBJECT_NAMES)[number], string> = {
  ISSUER: "Issuer",
  WORKSPACE: "Workspace",
  USER: "User",
  PROFILES: "Profiles",
  AGENT: "AgentSession",
  DATABASE: "Database",
};

export default defineFragment({
  id: ID,
  title: "Agents",
  settings: { provider: "", endpoint: "", model: "", "fast-model": "" } satisfies Settings,
  requires: [SettingsApi, Vault],
  bindings: {
    objects: OBJECT_NAMES.map((name) => ({
      name,
      module: "@statewalker/system.agents/objects",
      export: EXPORTS[name],
    })),
  },
  // the harness's objects' calls back, answered here in the runtime (host.ts)
  answer: answers,
  // its server part is src/server.ts (the `./server` entry): the host pairs the halves
  contributes: [
    // a member's turns, for whoever reaches it: every call names its member (`AgentMember`), whose
    // token the harness reads their files through; the fragment's instance only keeps sessions, as
    // the runtime's own work
    adapter<AgentsApi, typeof server>(Agents, (f) => agents(f.workspace, f.asRuntime().server)),
    adapter<ModelApi, typeof server>(Model, (f) => model(f.workspace, f.asRuntime().server)),
    command(GetAgentsStatus, async (ctx) => ctx.get(Agents).status()),
    // the owner's vault, written under the caller's token (an admin's, and the owner's alone)
    command(SetProviderKey, async (ctx, { key }) => {
      await ctx.get(Vault).put(VAULT_KEY, key.trim(), { caller: ctx.caller });
      return { ok: true as const };
    }),
    command(ClearProviderKey, async (ctx) => {
      await ctx.get(Vault).remove(VAULT_KEY, { caller: ctx.caller });
      return { ok: true as const };
    }),
    settingsGroup({ id: MODEL_SETTINGS, title: "Agents' model", icon: "bot", order: 41 }),
    // the provider, its endpoint and model are the owner's alone (their profile, the user scope):
    // where the owner's key goes is never a setting an editor of the runtime may write
    setting<Settings>({
      key: "provider",
      group: MODEL_SETTINGS,
      title: "Provider",
      description: "What the endpoint speaks; read from the owner's own settings only",
      type: "choice",
      choices: [
        { value: "", label: "None" },
        { value: "anthropic", label: "Claude API (Anthropic Messages)" },
        { value: "openai", label: "OpenAI-compatible chat completions" },
      ],
      order: 1,
    }),
    setting<Settings>({
      key: "endpoint",
      group: MODEL_SETTINGS,
      title: "Endpoint",
      description:
        "The provider's base URL: https://api.anthropic.com for the Claude API, https://api.openai.com/v1 for OpenAI when empty. Read from the owner's own settings only",
      type: "string",
      order: 2,
    }),
    setting<Settings>({
      key: "model",
      group: MODEL_SETTINGS,
      title: "Model",
      description:
        "The model the provider runs (claude-opus-5-5 for the Claude API when empty; required for OpenAI-compatible). Read from the owner's own settings only",
      type: "string",
      order: 3,
    }),
    setting<Settings>({
      key: "fast-model",
      group: MODEL_SETTINGS,
      title: "Fast model",
      description:
        "A smaller model of the same provider for many small requests, such as choosing the commands a task needs; the model above when empty. Read from the owner's own settings only",
      type: "string",
      order: 4,
    }),
  ],
});
