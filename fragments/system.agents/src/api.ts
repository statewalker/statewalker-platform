// The agents core fragment's public contract (statewalker/statewalker-root#940; ADR
// platform-ai-on-statewalker-ai): statewalker-ai's agent harness, bound in the application's
// Worker, as the runtime's other fragments reach it. A member's agent session: send to it (the
// answer's events come in parts while the turn runs), read it, and start a new one. The model is
// the owner's: its provider kind, endpoint and model from their own settings (the user scope),
// its key from their vault. A host that does not bind the harness's Durable Objects (plain Node)
// leaves it unavailable, and every call says so.

import { adapterToken, type CommandAccess, commandToken } from "@statewalker/core.kernel";

export const ID = "system.agents";

/** Where the owner keeps the model provider's key, in their vault. */
export const VAULT_KEY = `${ID}/api-key`;

/** The local names of the harness's Durable Object classes (`bindings.objects`). */
export const OBJECT_NAMES = [
  "ISSUER",
  "WORKSPACE",
  "USER",
  "PROFILES",
  "AGENT",
  "DATABASE",
] as const;

/** One step of a member's session, as the assistant shows it: what they said, what the agent
 * answered, a tool's call or its result. */
export interface AgentEvent {
  role: "user" | "agent" | "tool";
  text: string;
  at: number;
}

/** Whether the harness runs here, and whether the owner has chosen a model and set its key. */
export interface AgentsStatus {
  /** The host binds the harness's Durable Objects (CellB, workerd, Cloudflare; not plain Node). */
  available: boolean;
  /** The owner's settings name a provider whose endpoint and model are known. */
  configured: boolean;
  /** Why the agent cannot answer now, when it cannot. */
  reason?: string;
}

/** Who a turn is for: a member, and their level here (the runtime's principal). */
export interface AgentMember {
  user: string;
  level: CommandAccess;
  /** The member's token: their files are read through it, narrowed for an agent. */
  caller: string;
}

export interface AgentsApi {
  status(): Promise<AgentsStatus>;
  /** Sends `text` to the member's session (a new one when they have none) and follows the turn
   * to its end: the events it added, the user's first. `progress` gets the events so far each
   * time they grow. Throws "unavailable" where the harness does not run. */
  send(
    member: AgentMember,
    text: string,
    progress?: (events: AgentEvent[]) => void,
  ): Promise<AgentEvent[]>;
  /** The member's current session's events, oldest first (none without a session). */
  history(member: AgentMember): Promise<AgentEvent[]>;
  /** The member's next message starts a new session; the old one stays in the harness. */
  clear(user: string): Promise<void>;
}

/** The runtime's agents, on the workspace. */
export const Agents = adapterToken<AgentsApi>(`${ID}/agents`);

/** Where the agents stand here: available (the host runs the harness), configured (the owner's
 * model). Read by anyone; no secret is in it. */
export const GetAgentsStatus = commandToken<Record<string, never>, AgentsStatus>(`${ID}/status`, {
  access: "read",
  input: { type: "object", properties: {}, additionalProperties: false },
});

/** Keeps the model provider's key in the owner's vault (the owner's own command: never exposed). */
export const SetProviderKey = commandToken<{ key: string }, { ok: true }>(`${ID}/set-key`, {
  access: "admin",
});

/** Forgets the key: the agent cannot answer until another is set. */
export const ClearProviderKey = commandToken<Record<string, never>, { ok: true }>(
  `${ID}/clear-key`,
  { access: "admin" },
);
