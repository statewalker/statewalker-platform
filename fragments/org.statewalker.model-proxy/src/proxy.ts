// The proxy: one step at the provider the owner set (statewalker-platform#389): the session's
// step format at their endpoint (`POST <endpoint> { messages, tools }`, `Authorization: Bearer
// <key>`), the Claude API, or an OpenAI-compatible endpoint (src/providers.ts). The key is filled
// from the vault for this call only. Nothing of the caller's but the step goes (no header, no
// field), a redirect is not followed (a 3xx is a failure), a failure is reported by its status
// alone (an answer that is not JSON by that alone), and the key is cut out of the answer and of
// every failure's message, so a provider that echoes it gives the agent `[redacted]`.

import { isVaultRef, Vault, vaultRef, type Workspace } from "@statewalker/core.kernel";
import { type ModelProxyApi, type Step, type StepAnswer, VAULT_KEY } from "./api.js";
import { DEFAULT_ENDPOINTS, DEFAULT_MODELS, type ProviderKind, providerStep } from "./providers.js";

const redact = (value: unknown, key: string): unknown =>
  typeof value === "string"
    ? value.split(key).join("[redacted]")
    : Array.isArray(value)
      ? value.map((v) => redact(v, key))
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value).map(([k, v]) => [String(redact(k, key)), redact(v, key)]),
          )
        : value;

/** The owner's choice of provider: its kind, endpoint and model (from their profile only). */
export interface ProviderSettings {
  provider: ProviderKind;
  endpoint: string;
  model: string;
}

/** Where steps go and with which model, the kind's defaults filling what is not set; none when
 * the step format has no endpoint or an OpenAI-compatible one no model. */
export function resolve(s: ProviderSettings) {
  const endpoint = s.endpoint || DEFAULT_ENDPOINTS[s.provider] || "";
  const model = s.model || DEFAULT_MODELS[s.provider] || "";
  if (!endpoint || (s.provider !== "step" && !model)) return undefined;
  return { kind: s.provider, endpoint, model };
}

export function modelProxy(
  workspace: Workspace,
  settings: () => Promise<ProviderSettings>,
): ModelProxyApi {
  const vault = () => workspace.require(Vault);
  return {
    async ready() {
      return !!resolve(await settings()) && (await vault().keys()).includes(VAULT_KEY);
    },
    async step(step: Step): Promise<StepAnswer> {
      const target = resolve(await settings());
      if (!target) throw new Error("No model provider endpoint");
      const key = await vault().fill(vaultRef(VAULT_KEY));
      if (typeof key !== "string" || isVaultRef(key)) throw new Error("No model provider key");
      let answer: StepAnswer;
      try {
        answer = await providerStep({ ...target, key }, step);
      } catch (e) {
        // a failure's message reaches the session: the key is cut out of it too
        throw new Error(String(redact(String((e as Error)?.message ?? e), key)));
      }
      return redact(answer, key) as StepAnswer;
    },
  };
}
