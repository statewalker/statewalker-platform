// The agents core fragment (statewalker/statewalker-root#940; ADR platform-ai-on-statewalker-ai):
// statewalker-ai's agent harness in the application's own deployment. Its six Durable Object
// classes are declared here by their module (objects.ts, which only the Worker imports) and bound
// by the host; the embedding host (host.ts) gives them the runtime's members, its files under the
// path rules for agents, and the owner's model and key; the `Agents` adapter (agents.ts) runs a
// member's turns through the fragment's instance (server.ts); the `Model` adapter (model.ts) sends
// one-shot requests of the owner's model through the harness's model gateway, in the runtime, for
// fragments running their own loop (statewalker/statewalker-root#944). On a host that binds no class
// (plain Node) the status says "unavailable" and every send does; `Model` works there too.

import {
  command,
  defineFragment,
  provide,
  Settings as SettingsApi,
  setting,
  settingsGroup,
  Vault,
} from "@statewalker/core.kernel";
import { agents } from "./agents.js";
import {
  Agents,
  ClearProviderKey,
  GetAgentsStatus,
  ID,
  Model,
  OBJECT_NAMES,
  SetProviderKey,
  VAULT_KEY,
} from "./api.js";
import { answers } from "./host.js";
import { model } from "./model.js";
import { type Link, type Settings, server } from "./server.js";

const GROUP = `${ID}/model`;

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
  version: "1.0.0",
  title: "Agents",
  settings: { provider: "", endpoint: "", model: "" } satisfies Settings,
  requires: [SettingsApi, Vault],
  bindings: {
    objects: OBJECT_NAMES.map((name) => ({
      name,
      module: "@statewalker/system.agents/objects",
      export: EXPORTS[name],
    })),
  },
  server,
  contributes: (f: Link) => {
    // the harness's objects' calls back, answered here in the runtime (host.ts)
    f.answer(answers);
    return contributions(f);
  },
});

const contributions = (f: Link) => [
  provide(Agents, { level: "workspace", create: (workspace) => agents(workspace, f) }),
  provide(Model, { level: "workspace", create: (workspace) => model(workspace) }),
  command(
    GetAgentsStatus,
    async ({ workspace }) => workspace.require(Agents).status(),
    "Agents Status",
  ),
  command(
    SetProviderKey,
    async (scope, { key }) => {
      const value = String(key ?? "").trim();
      if (!value) throw new Error("No key given");
      await scope.workspace.require(Vault).put(VAULT_KEY, value, { caller: scope.caller });
      return { ok: true as const };
    },
    "Set the Model Provider Key…",
  ),
  command(
    ClearProviderKey,
    async (scope) => {
      await scope.workspace.require(Vault).remove(VAULT_KEY, { caller: scope.caller });
      return { ok: true as const };
    },
    "Forget the Model Provider Key",
  ),
  settingsGroup({ id: GROUP, title: "Agents' model", order: 41 }),
  // the provider, its endpoint and model are the owner's alone (their profile, the user scope):
  // where the owner's key goes is never a setting an editor of the runtime may write
  setting<Settings>({
    key: "provider",
    group: GROUP,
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
    group: GROUP,
    title: "Endpoint",
    description:
      "The provider's base URL: https://api.anthropic.com for the Claude API, https://api.openai.com/v1 for OpenAI when empty. Read from the owner's own settings only",
    type: "string",
    order: 2,
  }),
  setting<Settings>({
    key: "model",
    group: GROUP,
    title: "Model",
    description:
      "The model the provider runs (claude-opus-5-5 for the Claude API when empty; required for OpenAI-compatible). Read from the owner's own settings only",
    type: "string",
    order: 3,
  }),
];
