// The sandbox fragment's server part (its Durable Object, one per app runtime), its package's
// `./server` entry, built and loaded apart from the runtime half: the grant, kept in the
// fragment's own instance, with its revision. It knows no view: it announces each change as the
// typed change `GrantChanged`, and the views that declare it reload.

import { changed, defineServer, type ServerOf } from "@statewalker/core.kernel";
import { GrantChanged } from "./api.js";
import { EMPTY_GRANT, type SandboxGrant } from "./grant.js";
import type { GrantsApi } from "./grants.js";

const methods = {
  grant: ({ kv }): { grant: SandboxGrant; revision: number } => ({
    grant: kv.get<SandboxGrant>("grant") ?? EMPTY_GRANT,
    revision: kv.get<number>("revision") ?? 0,
  }),
  setGrant: ({ kv, emit }, grant: SandboxGrant): number => {
    const revision = (kv.get<number>("revision") ?? 0) + 1;
    kv.put("grant", grant);
    kv.put("revision", revision);
    emit(changed(GrantChanged, { revision }));
    return revision;
  },
} satisfies ServerOf<GrantsApi>; // the gateway's methods, each with its context

export const server = defineServer(methods);
