// The sandbox fragment's public contract (statewalker/statewalker-root#848), in the fragment
// declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): its id, its
// grant, its commands with their title, input, output and errors (in Valibot, plain JSON Schema at
// run time), its adapter (the only gateway to its server part), its typed change and its view.
// statewalker-platform's old apps/sandbox demo rebuilt on the platform.

import { adapterToken, changeToken, commandToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";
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

/** The grant and its revision, as the server part keeps them: for the fragment's commands and
 * view. It acts as its caller. */
export interface GrantsApi {
  grant(): Promise<{ grant: SandboxGrant; revision: number }>;
  /** Keeps a checked grant; its new revision. */
  setGrant(grant: SandboxGrant): Promise<number>;
}
export const Grants = adapterToken<GrantsApi>(`${ID}/grants`);

/** The grant changed: its new revision. */
export const GrantChanged = changeToken<{ revision: number }>(`${ID}/grant-changed`);

const Strings = v.array(v.string());
const GrantSchema = v.object({
  folder: v.optional(v.pipe(v.string(), v.description("A resource URI: the sandbox's /"))),
  commands: v.pipe(Strings, v.description("The commands it may call")),
  network: v.pipe(Strings, v.description("The origins its requests are proxied to")),
});
const GrantStateSchema = v.object({
  grant: GrantSchema,
  revision: v.pipe(v.number(), v.integer(), v.minValue(0), v.description("One more each change")),
  offered: v.pipe(
    v.array(v.object({ id: v.string(), title: v.string(), access: v.string() })),
    v.description("The commands a sandbox may be granted here"),
  ),
});

/** The grant, its revision and the commands a sandbox may be offered. */
export const GetGrant = commandToken(`${ID}/grant`, {
  title: "Sandbox Grant",
  access: "read",
  input: json(v.strictObject({})),
  output: json(GrantStateSchema),
});
/** Replaces the grant; refuses it whole (keeping the old one) when any part is refused. The
 * runtime's owner only: a grant widens what code nobody reviewed may do. */
export const SetGrant = commandToken(`${ID}/set-grant`, {
  title: "Set Sandbox Grant",
  access: "admin",
  input: json(
    v.strictObject({
      folder: v.optional(v.pipe(v.string(), v.description("A resource URI: the sandbox's /"))),
      commands: v.pipe(
        Strings,
        v.description("The commands it may call (<fragment-id>/<command-id>)"),
      ),
      network: v.pipe(Strings, v.description("The http(s) origins its requests are proxied to")),
    }),
  ),
  output: json(GrantStateSchema),
  errors: {
    refused: json(
      v.pipe(
        v.object({ reason: v.string() }),
        v.description("The grant is refused, the old one kept: {reason}"),
      ),
    ),
  },
});
/** Opens the sandbox view. */
export const ShowSandbox = commandToken(`${ID}/show`, {
  title: "Sandbox",
  access: "read",
  output: json(v.object({ surfaceId: v.pipe(v.string(), v.description("The view's surface")) })),
});
