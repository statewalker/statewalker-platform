// The model proxy fragment (statewalker/statewalker-root#847, A5; apps/assistant's model-proxy):
// the assistant's sessions step at a model provider through it when the user has set an endpoint
// (a setting) and a key (in their vault); otherwise they stay on the fake model.

import {
  command,
  defineFragment,
  provide,
  Settings as SettingsApi,
  setting,
  settingsGroup,
  Vault,
} from "@statewalker/core.kernel";
import { ClearProviderKey, ID, ModelProxy, SetProviderKey, VAULT_KEY } from "./api.js";
import { isProvider } from "./providers.js";
import { modelProxy } from "./proxy.js";

type Settings = { provider: string; endpoint: string; model: string };
const GROUP = `${ID}/provider`;

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Model Proxy",
  settings: { provider: "step", endpoint: "", model: "" } satisfies Settings,
  requires: [Vault, SettingsApi],
  contributes: () => [
    provide(ModelProxy, {
      level: "workspace",
      // the provider, its endpoint and model are the owner's alone (their profile, the user
      // scope): where the owner's key goes is never a setting an editor of the runtime may write
      // (gate of #302)
      create: (workspace) => {
        const own = async (key: string) => {
          const { user } = await workspace.require(SettingsApi).inspect(`${ID}/${key}`);
          return typeof user === "string" ? user.trim() : "";
        };
        return modelProxy(workspace, async () => {
          const provider = await own("provider");
          return {
            provider: isProvider(provider) ? provider : "step",
            endpoint: await own("endpoint"),
            model: await own("model"),
          };
        });
      },
    }),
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
    settingsGroup({ id: GROUP, title: "Model provider", order: 41 }),
    setting<Settings>({
      key: "provider",
      group: GROUP,
      title: "Provider",
      description: "What the endpoint speaks; read from your own settings only",
      type: "choice",
      choices: [
        { value: "step", label: "The session's step format" },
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
        "Where each step of a session goes: for the step format, POST { messages, tools }; for the Claude API its base URL (https://api.anthropic.com when empty); for OpenAI-compatible, the chat completions URL (OpenAI's when empty). Read from your own settings only",
      type: "string",
      order: 2,
    }),
    setting<Settings>({
      key: "model",
      group: GROUP,
      title: "Model",
      description:
        "The model the provider runs (claude-opus-5-5 for the Claude API when empty; required for OpenAI-compatible). Read from your own settings only",
      type: "string",
      order: 3,
    }),
  ],
});
