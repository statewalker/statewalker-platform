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
  provide,
  Settings as SettingsApi,
  setting,
  settingsGroup,
  Vault,
  Views,
} from "@statewalker/core.sdk";
import { HelpSource } from "@statewalker/system.workbench/api";
import { agents } from "./agents.js";
import {
  Agents,
  type AgentsApi,
  ClearProviderKey,
  GetAgentsStatus,
  GetModelUsage,
  ID,
  MODEL_KEY_TYPE,
  MODEL_SETTINGS,
  Model,
  type ModelApi,
  OBJECT_NAMES,
  SetProviderKey,
  ShowModelUsage,
  USAGE_TYPE,
  Usage,
  type UsageApi,
  usageView,
} from "./api.js";
import { agentsHelp } from "./help.js";
import { answers } from "./host.js";
import { clearKey, keyType, setKey } from "./key.js";
import { missingCommand } from "./missing.js";
import { model, usage } from "./model.js";
import type { Settings, server } from "./server.js";
import { usageType } from "./usage.js";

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
  settings: {
    provider: "",
    endpoint: "",
    model: "",
    "fast-model": "",
    "monthly-tokens": "",
  } satisfies Settings,
  requires: [SettingsApi, Vault, Views],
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
    adapter<UsageApi, typeof server>(Usage, (f) => usage(f.workspace, f.asRuntime().server)),
    command(GetModelUsage, async (ctx, { month }) => ctx.get(Usage).month(month)),
    command(
      ShowModelUsage,
      async (ctx) => {
        const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : "";
        return {
          surfaceId: await ctx.get(Views).open({
            id: usageView(user),
            type: USAGE_TYPE,
            params: user ? { user } : {},
          }),
        };
      },
      { menu: { menu: "settings", icon: "gauge" } },
    ),
    usageType,
    command(GetAgentsStatus, async (ctx) => ctx.get(Agents).status()),
    missingCommand(),
    // the owner's vault, written under the caller's token (an admin's, and the owner's alone)
    command(SetProviderKey, (ctx, { key }) => setKey(ctx, key)),
    command(ClearProviderKey, (ctx) => clearKey(ctx)),
    keyType,
    settingsGroup({
      id: MODEL_SETTINGS,
      title: "Agents' model",
      description:
        "The model that every agent here answers with, and its key. The workspace's owner chooses it, for everyone.",
      icon: "bot",
      order: 41,
      everyone: true,
      view: { id: MODEL_KEY_TYPE, type: MODEL_KEY_TYPE },
    }),
    // the provider, its endpoint and model are the owner's alone (their profile, the user scope):
    // where the owner's key goes is never a setting an editor of the runtime may write
    setting<Settings>({
      key: "provider",
      group: MODEL_SETTINGS,
      scope: "user",
      title: "Provider",
      description: "What the endpoint speaks",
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
      scope: "user",
      title: "Endpoint",
      description:
        "The provider's base URL: https://api.anthropic.com for the Claude API, https://api.openai.com/v1 for OpenAI when empty",
      type: "string",
      order: 2,
    }),
    setting<Settings>({
      key: "model",
      group: MODEL_SETTINGS,
      scope: "user",
      title: "Model",
      description:
        "The model the provider runs (claude-opus-5-5 for the Claude API when empty; required for OpenAI-compatible)",
      type: "string",
      order: 3,
    }),
    setting<Settings>({
      key: "fast-model",
      group: MODEL_SETTINGS,
      scope: "user",
      title: "Fast model",
      description:
        "A smaller model of the same provider for many small requests, such as choosing the commands a task needs; the model above when empty",
      type: "string",
      order: 4,
    }),
    setting<Settings>({
      key: "monthly-tokens",
      group: MODEL_SETTINGS,
      scope: "user",
      title: "Monthly limit",
      description:
        "The most tokens the model may read and write in a month (UTC), for everyone here together: 2000000, 500k or 2M; no limit when empty",
      type: "string",
      order: 5,
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => agentsHelp }) }),
  ],
});
