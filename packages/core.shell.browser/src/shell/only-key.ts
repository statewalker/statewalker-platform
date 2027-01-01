// Telling a person, once in a browser, that it is the only way into their name: a browser may clear
// what it keeps, and the key with it.

import { isOnlyWay, needsNoLogin, person } from "../connection/index.js";

const TOLD = "statewalker.only-key-told";

/** Calls `tell` when this browser is the only way into the person's name, and it was not said here
 * yet. A host that is away, or a browser that keeps nothing, says nothing. */
export async function tellOnlyKey(
  tell: () => void,
  {
    open = needsNoLogin,
    who = person,
    storage = () => localStorage,
  }: {
    open?: () => Promise<boolean>;
    who?: Pick<typeof person, "name" | "ways">;
    storage?: () => Pick<Storage, "getItem" | "setItem">;
  } = {},
): Promise<void> {
  try {
    if (storage().getItem(TOLD) || (await open())) return;
    const name = await who.name();
    if (!name || !isOnlyWay(await who.ways()) || storage().getItem(TOLD)) return;
    storage().setItem(TOLD, name);
    tell();
  } catch {
    // said the next time the page opens
  }
}
