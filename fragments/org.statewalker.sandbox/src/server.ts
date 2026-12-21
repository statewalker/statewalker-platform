// The sandbox fragment's server part (its Durable Object, one per app runtime), its package's
// `./server` entry, built and loaded apart from the runtime half: the grant, kept in the
// fragment's own instance, with its revision. It knows no view: it announces each change as the
// typed change `GrantChanged`, and the views that declare it reload.

import { changed, defineServer, type ServerOf } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { GrantChanged } from "./api.js";
import { EMPTY_GRANT, type SandboxGrant } from "./grant.js";
import type { GrantsApi } from "./grants.js";

const Strings = { type: "array", items: { type: "string" } } as const;

/** Its stored state: the grant (none granted until set) and its revision. */
const state = {
  grant: s.json<SandboxGrant>(
    {
      type: "object",
      properties: { folder: { type: "string" }, commands: Strings, network: Strings },
      required: ["commands", "network"],
    },
    { default: EMPTY_GRANT },
  ),
  revision: s.integer({ default: 0 }),
};

const methods = {
  grant: ({ state }): { grant: SandboxGrant; revision: number } => ({
    grant: state.get("grant"),
    revision: state.get("revision"),
  }),
  setGrant: ({ state, emit }, grant: SandboxGrant): number => {
    const revision = state.get("revision") + 1;
    state.put("grant", grant);
    state.put("revision", revision);
    emit(changed(GrantChanged, { revision }));
    return revision;
  },
} satisfies ServerOf<GrantsApi, typeof state>; // the gateway's methods, each with its context

export const server = defineServer(methods, { state });
