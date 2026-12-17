// The proxy: one step at the provider's endpoint, `POST <endpoint> { messages, tools }` with
// `Authorization: Bearer <key>`, the key filled from the vault for this call only. Nothing of the
// caller's but the step goes (no header, no field), a redirect is not followed (a 3xx is a
// failure), a failure is reported by its status alone (an answer that is not JSON by that alone),
// and the key is cut out of the answer and of every failure's message, so a provider that echoes
// it gives the agent `[redacted]`.

import { isVaultRef, Vault, vaultRef, type Workspace } from "@statewalker/core.kernel";
import { type ModelProxyApi, type Step, type StepAnswer, VAULT_KEY } from "./api.js";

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

export function modelProxy(workspace: Workspace, endpoint: () => Promise<string>): ModelProxyApi {
  const vault = () => workspace.require(Vault);
  return {
    async ready() {
      return !!(await endpoint()) && (await vault().keys()).includes(VAULT_KEY);
    },
    async step(step: Step): Promise<StepAnswer> {
      const url = await endpoint();
      if (!url) throw new Error("No model provider endpoint");
      const key = await vault().fill(vaultRef(VAULT_KEY));
      if (typeof key !== "string" || isVaultRef(key)) throw new Error("No model provider key");
      let answer: StepAnswer;
      try {
        const res = await fetch(url, {
          method: "POST",
          redirect: "manual",
          headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
          body: JSON.stringify({ messages: step.messages, tools: step.tools }),
        });
        if (!res.ok) throw new Error(`The model provider answered ${res.status}`);
        const text = await res.text();
        try {
          answer = JSON.parse(text) as StepAnswer;
        } catch {
          // never the body itself: it may hold anything, the key among it
          throw new Error("The model provider's answer is not JSON");
        }
      } catch (e) {
        // a failure's message reaches the session: the key is cut out of it too
        throw new Error(String(redact(String((e as Error)?.message ?? e), key)));
      }
      return redact(
        {
          ...(typeof answer.text === "string" ? { text: answer.text } : {}),
          ...(Array.isArray(answer.toolCalls) ? { toolCalls: answer.toolCalls } : {}),
        },
        key,
      ) as StepAnswer;
    },
  };
}
