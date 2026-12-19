# @statewalker/fragment.model-proxy

Connects the assistant's sessions to a model provider: the Claude API, any OpenAI-compatible chat completions endpoint, or an endpoint speaking the session's own step format. The user picks the provider, its endpoint and model in their own settings and keeps its key in their vault, and each step of a session goes to that provider with the key. Nothing an agent can reach ever carries the key.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.model-proxy/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `set-key` | Set the Model Provider Key… | write |  |
| `clear-key` | Forget the Model Provider Key | write |  |

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.model-proxy/api` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.model-proxy/provider` | `"step"` | Provider (choice, group `org.statewalker.model-proxy/provider`) |
| `org.statewalker.model-proxy/endpoint` | `""` | Endpoint (string, group `org.statewalker.model-proxy/provider`) |
| `org.statewalker.model-proxy/model` | `""` | Model (string, group `org.statewalker.model-proxy/provider`) |

**Requires**

`runtime/vault` (adapter), `runtime/settings` (adapter)
<!-- provides:end -->

- The adapter `ModelProxy` (`/api`, per workspace): `ready()` is true when the provider has its endpoint (and, for OpenAI-compatible, a model) and the key is in the vault (no value is read); `step({ messages, tools })` answers `{ text?, toolCalls? }`.
- Providers (`provider` setting): `step` (the default) posts the step as it is; `anthropic` calls the Claude API's Messages through the official SDK (`@anthropic-ai/sdk`), at `https://api.anthropic.com` unless the endpoint names another base URL, with `claude-opus-5-5` unless a model is set (models that take it get the server-side refusal fallback); `openai` posts chat completions to the endpoint (OpenAI's when empty) with the model the user names. For the last two the step's messages become the provider's transcript: the `system` messages its instructions, a `tool` message and the `result` after it the provider's own tool call and result; tool names are made provider-safe for the request and named back in the answer.
- `set-key` (`{ key }`) puts the key into the user's vault at `org.statewalker.model-proxy/api-key`; `clear-key` removes it, and sessions go back to the fake model. Both are the user's own: neither is exposed to agents or MCP.
- The provider, endpoint and model are read from the owner's profile (the settings' user scope) only. A value set in the runtime's workspace settings is not used: where the owner's key goes is never a setting an editor of the runtime may write.
- In the step format a step is `POST <endpoint> { messages, tools }` with `Authorization: Bearer <key>`, the key filled from the vault for that call only. For every provider, nothing of the caller's but the step goes; one step is one request (no retry); a redirect is not followed (a 3xx is a failure); a failure is reported by its status alone, and an answer that is not JSON by that alone; the key is cut out of the answer and of every failure's message (`[redacted]`).

## Requires

- The runtime's `Vault` and `Settings` (its `requires`), and a page holding the user's vault to unseal the key when the runtime has not yet.
- `@statewalker/core.kernel`.
- To set the endpoint, an application also needs `system.workbench` (`SetSetting`).

## Use

```ts
import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { testApplication } from "@statewalker/core.host.node/testing";
import { vaultAgent } from "@statewalker/core.page.browser/vault";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import modelProxy from "@statewalker/fragment.model-proxy";
import { SetProviderKey } from "@statewalker/fragment.model-proxy/api";

const app = await testApplication([l10n, workbench, modelProxy]);
// a page holding the owner's vault
servePageFiles(app.host.connect(app.runtime, "storage") as never, async () => new MemFilesApi(), vaultAgent(async () => "pw"));
await app.run(SetProviderKey, { key: "sk-…" }); // { ok: true }
// the Claude API, at its default endpoint with its default model (claude-opus-5-5)
await app.run(SetSetting, { key: "org.statewalker.model-proxy/provider", value: "anthropic", scope: "user" });
// ModelProxy.ready() is now true; a fragment that requires ModelProxy steps through it
// or an endpoint speaking the step format:
// SetSetting { key: "org.statewalker.model-proxy/provider", value: "step" } and
// SetSetting { key: "org.statewalker.model-proxy/endpoint", value: "https://provider.example/next" }
```

An application includes it by listing `org.statewalker.model-proxy` in its `Application.fragments`, as the assistant application (`apps/assistant/application.ts`) does; `org.statewalker.assistant`'s sessions step through it when `ready()`, else on the fake model.

## Test

- `tests/providers.test.ts`, on the same test application with local servers playing the providers: the Claude API gets the transcript as Messages (instructions as `system`, a call and its result as `tool_use` and `tool_result`), the key in the SDK's header, the default model with its refusal fallback, and its tool calls are named back; a failure by its status alone, once, no redirect followed, a refusal said; an OpenAI-compatible endpoint is ready only with a model and gets chat completions with `tool_calls`; the provider, endpoint and model in the workspace settings are not used.
- `tests/contract.test.ts`: the fragment's id is its api's `ID`, its commands are under it, and none is exposed to agents.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, the fragment and a probe fragment that steps through `ModelProxy`, with a page holding the vault, Node): ready only with a key in the vault and an endpoint in the owner's own settings, and no stored byte holds the key; a step reaches a local provider with the key, which is cut out of the answer; an endpoint in the workspace settings is not used; a redirect is not followed, and failures and non-JSON answers never carry the key; no command is an agent's tool.
- `apps/assistant/tests/model-proxy.test.ts`: the fake model without a provider; with one, the key in the header and nowhere in the session; tool calls under the policy; no redirect followed; a failure by its status, the key cut out.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 7 of 8: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.kernel`](../../packages/core.kernel).
- Used by: [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.fsm-process`](../org.statewalker.fsm-process), [`org.statewalker.wiki`](../org.statewalker.wiki), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio).
<!-- layer:end -->
