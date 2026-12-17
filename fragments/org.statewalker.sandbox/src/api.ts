// The sandbox fragment's public contract (statewalker/statewalker-root#848): its id, its grant, its
// commands and its view. statewalker-platform's old apps/sandbox demo rebuilt on the platform.

import { commandToken, type JsonSchema } from "@statewalker/core.kernel";
import type { SandboxGrant } from "./grant.js";

export type { SandboxGrant } from "./grant.js";

export const ID = "org.statewalker.sandbox";

/** A command a sandbox may be granted: exposed to agents, not a system one, not the sandbox's. */
export interface OfferedCommand {
  id: string;
  title: string;
  access: string;
}

/** The grant as the runtime keeps it, with its revision (one more on every change). */
export interface GrantState {
  grant: SandboxGrant;
  revision: number;
  offered: OfferedCommand[];
}

/** The sandbox view's object (one per runtime). */
export const SANDBOX_VIEW = "sandbox";
export const SANDBOX_TYPE = `${ID}/sandbox`;

const strings: JsonSchema = { type: "array", items: { type: "string" } };

/** The grant, its revision and the commands a sandbox may be offered. */
export const GetGrant = commandToken<Record<string, never>, GrantState>(`${ID}/grant`, {
  access: "read",
  input: { type: "object", properties: {}, additionalProperties: false },
});
/** Replaces the grant; refuses it whole (keeping the old one) when any part is refused. The
 * runtime's owner only: a grant widens what code nobody reviewed may do. */
export const SetGrant = commandToken<SandboxGrant, GrantState>(`${ID}/set-grant`, {
  access: "admin",
  input: {
    type: "object",
    properties: {
      folder: { type: "string", description: "A resource URI: the sandbox's /" },
      commands: strings,
      network: strings,
    },
    required: ["commands", "network"],
    additionalProperties: false,
  },
});
/** Opens the sandbox view. */
export const ShowSandbox = commandToken<Record<string, never>, { surfaceId: string }>(
  `${ID}/show`,
  { access: "read" },
);
