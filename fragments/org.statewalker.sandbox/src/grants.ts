// The sandbox's own adapter, the only gateway to its server part (ADR fragment-declaration-api):
// the grant and its revision. It is not in api.ts: no other fragment is meant to write the grant.
// A token can still be made from its id, so the adapter checks every grant it keeps itself
// (`checkGrant`, against the commands offered here), whoever calls it; the command's admin level
// stays the one way people and agents set it.

import { adapterToken } from "@statewalker/core.kernel";
import { ID, type SandboxGrant } from "./api.js";

export interface GrantsApi {
  grant(): Promise<{ grant: SandboxGrant; revision: number }>;
  /** Checks a grant and keeps it (throws `SandboxGrantError` for one refused, keeping the old
   * one); its new revision. */
  setGrant(grant: SandboxGrant): Promise<number>;
}
export const Grants = adapterToken<GrantsApi>(`${ID}/grants`);
