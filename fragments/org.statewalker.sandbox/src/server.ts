// The sandbox fragment's server part: the grant, kept in the fragment's own instance (one per app
// runtime), with its revision. It knows no view: it announces each change as the typed change
// `GrantChanged`, and the views that declare it reload.

import { changed, defineServer } from "@statewalker/core.kernel";
import { GrantChanged } from "./api.js";
import { EMPTY_GRANT, type SandboxGrant } from "./grant.js";

export const server = defineServer({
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
});
