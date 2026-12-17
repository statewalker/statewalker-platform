// The model proxy's public contract (statewalker/statewalker-root#847, A5): the session's step
// format, the adapter the assistant's sessions call, and the command that keeps the provider's key
// in the user's vault.

import { adapterToken, commandToken } from "@statewalker/core.kernel";

export const ID = "org.statewalker.model-proxy";

/** Where the key is in the user's vault. */
export const VAULT_KEY = `${ID}/api-key`;

/** A step: the session's messages and the tools it offers, as the provider receives them. */
export interface Step {
  /** `system`: an agent plugin's instructions; then the session's events. */
  messages: { role: "system" | "user" | "agent" | "tool"; text: string }[];
  tools: { name: string; description?: string; input?: unknown }[];
}

/** The provider's answer: some text, tool calls, or both. */
export interface StepAnswer {
  text?: string;
  toolCalls?: { name: string; args?: unknown }[];
}

export interface ModelProxyApi {
  /** Whether the provider is set: an endpoint and a key in the vault (no value is read). */
  ready(): Promise<boolean>;
  /** One step at the provider, with the key; the key is cut out of what it answers. */
  step(step: Step, options?: { caller?: string }): Promise<StepAnswer>;
}
export const ModelProxy = adapterToken<ModelProxyApi>(`${ID}/api`);

/** Keeps the provider's key in the user's vault (the user's own command: never exposed). */
export const SetProviderKey = commandToken<{ key: string }, { ok: true }>(`${ID}/set-key`);
/** Forgets it: sessions go back to the fake model. */
export const ClearProviderKey = commandToken<Record<string, never>, { ok: true }>(
  `${ID}/clear-key`,
);
