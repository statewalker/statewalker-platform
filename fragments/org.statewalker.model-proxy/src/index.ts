// The model proxy fragment (statewalker/statewalker-root#847, A5; apps/assistant's model-proxy):
// the assistant's sessions step at a model provider through it when the user has set an endpoint
// (a setting) and a key (in their vault); otherwise they stay on the fake model.

import {
  command,
  defineFragment,
  provide,
  setting,
  settingsGroup,
  Vault,
} from "@statewalker/core.kernel";
import { ClearProviderKey, ID, ModelProxy, SetProviderKey, VAULT_KEY } from "./api.js";
import { modelProxy } from "./proxy.js";

type Settings = { endpoint: string };
const GROUP = `${ID}/provider`;

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Model Proxy",
  settings: { endpoint: "" } satisfies Settings,
  requires: [Vault],
  contributes: (f) => [
    provide(ModelProxy, {
      level: "workspace",
      create: (workspace) =>
        modelProxy(workspace, async () => String((await f.setting(workspace, "endpoint")) ?? "")),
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
      key: "endpoint",
      group: GROUP,
      title: "Endpoint",
      description: "Where each step of a session goes (POST { messages, tools })",
      type: "string",
    }),
  ],
});
