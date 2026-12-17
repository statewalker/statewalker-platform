# @statewalker/fragment.model-proxy

The fragment `org.statewalker.model-proxy`: the model provider of the assistant's sessions. Its key is kept in the user's vault; each step goes to the provider's endpoint with the key, which nothing an agent reaches carries (the assistant application, statewalker-root#847).

## Provides

- The adapter `ModelProxy` (`@statewalker/fragment.model-proxy/api`, per workspace): `ready()` (an endpoint is set and the key is in the vault; no value is read) and `step({ messages, tools })` (`{ text?, toolCalls? }`).
- Commands, the user's only (no exposure): `org.statewalker.model-proxy/set-key` (`{ key }`, into the user's vault at `org.statewalker.model-proxy/api-key`, under the owner's token) and `clear-key`.
- The setting `org.statewalker.model-proxy/endpoint`, in the group `org.statewalker.model-proxy/provider`.
- The proxy: `POST <endpoint> { messages, tools }` with `Authorization: Bearer <key>`, the key filled from the vault for that call only. Nothing of the caller's but the step goes; a redirect is not followed (a 3xx is a failure); a failure is reported by its status alone; the key is cut out of the answer (`[redacted]`). The provider speaks the session's step format; an adapter to a real provider's API is not built.

## Requires

- The runtime's `Vault` (its `requires`), and a page holding the vault to unseal the key when the runtime has not yet.
- `@statewalker/core.kernel`.

## Use

The assistant application (`apps/platform-model/apps/assistant.ts`) includes it; `org.statewalker.assistant`'s sessions step through it when `ready()`, else on the fake model.

## Test

`tests/contract.test.ts`: the fragment and its api, no agent exposure. `apps/platform-model/test/model-proxy.test.ts`: the fake model without a provider; with one, the key in the header and nowhere in the session; tool calls under the policy; no redirect followed; a failure by its status, the key cut out. `pnpm test`.
