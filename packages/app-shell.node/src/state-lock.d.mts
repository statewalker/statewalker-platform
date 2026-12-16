/**
 * The state folder for a launch with no `data` (state-lock.mjs): `shared` when no live launch
 * holds it, else a temporary folder of its own. `release()` frees the shared folder, or removes
 * the own one.
 */
export function claimState(shared: string): { readonly dir: string; release(): void };
