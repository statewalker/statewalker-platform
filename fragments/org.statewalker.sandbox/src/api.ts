// The sandbox fragment's public contract (statewalker/statewalker-root#848), in the fragment
// declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): its id, its
// grant, its commands with their title, input, output and errors (written in core.sdk's schema
// API, plain JSON Schema as they are), its typed change and its view; every key built by
// `declare(ID)` from the id written once. Its adapter, the only gateway to its server part, is its
// own (src/grants.ts): no other fragment writes the grant.
// statewalker-platform's old apps/sandbox demo rebuilt on the platform.

import { declare, s } from "@statewalker/core.sdk/schema";
import type { SandboxGrant } from "./grant.js";

export type { SandboxGrant } from "./grant.js";

export const ID = "org.statewalker.sandbox";
const { command, change, viewObject } = declare(ID);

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

/** The sandbox view's object (one per runtime) and its type. */
export const Sandbox = viewObject("sandbox");
export const SANDBOX_VIEW = Sandbox.id;
export const SANDBOX_TYPE = Sandbox.type;

/** The grant changed: its new revision. */
export const GrantChanged = change<{ revision: number }>("grant-changed");

const Strings = s.array(s.string());
const Folder = s.optional(s.string({ description: "A resource URI: the sandbox's /" }));
const GrantSchema = s.object({
  folder: Folder,
  commands: s.describe(Strings, "The commands it may call"),
  network: s.describe(Strings, "The origins its requests are proxied to"),
});
const GrantStateSchema = s.object({
  grant: GrantSchema,
  revision: s.integer({ minimum: 0, description: "One more each change" }),
  offered: s.array(s.object({ id: s.string(), title: s.string(), access: s.string() }), {
    description: "The commands a sandbox may be granted here",
  }),
});

/** The grant, its revision and the commands a sandbox may be offered. */
export const GetGrant = command("grant", {
  title: "Sandbox Grant",
  access: "read",
  input: {},
  output: GrantStateSchema,
});
/** Replaces the grant; refuses it whole (keeping the old one) when any part is refused. The
 * runtime's owner only: a grant widens what code nobody reviewed may do. */
export const SetGrant = command("set-grant", {
  title: "Set Sandbox Grant",
  access: "admin",
  input: {
    folder: Folder,
    commands: s.describe(Strings, "The commands it may call (<fragment-id>/<command-id>)"),
    network: s.describe(Strings, "The http(s) origins its requests are proxied to"),
  },
  output: GrantStateSchema,
  errors: {
    refused: s.object(
      { reason: s.string() },
      { description: "The grant is refused, the old one kept: {reason}" },
    ),
  },
});
/** Opens the sandbox view. */
export const ShowSandbox = command("show", {
  title: "Sandbox",
  tags: ["sandbox", "development"],
  access: "read",
  output: s.object({ surfaceId: s.string({ description: "The view's surface" }) }),
});
