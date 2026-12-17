// The sandbox fragment's server half: the grant, kept in the fragment's own instance (one per app
// runtime), with its revision.

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";
import { EMPTY_GRANT, type SandboxGrant } from "./grant.js";

export const server = defineServer({
  grant: ({ kv }): { grant: SandboxGrant; revision: number } => ({
    grant: kv.get<SandboxGrant>("grant") ?? EMPTY_GRANT,
    revision: kv.get<number>("revision") ?? 0,
  }),
  setGrant: ({ kv }, grant: SandboxGrant): number => {
    const revision = (kv.get<number>("revision") ?? 0) + 1;
    kv.put("grant", grant);
    kv.put("revision", revision);
    return revision;
  },
});

export type Link = FragmentLink<typeof server>;
