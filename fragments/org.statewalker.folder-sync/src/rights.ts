// Who may do what with a pair. Its files pass from one folder to the other, so whoever sees or
// changes it needs the right on both.

import {
  Access,
  type CommandScope,
  type ResourceAccess,
  type Workspace,
} from "@statewalker/core.sdk";
import type { Pair } from "./api.js";
import { SIDES } from "./engine.js";
import { pairsOf } from "./pairs.js";
import { addressOf } from "./places.js";

/** What someone may do at a file, named as it is. */
export type May = (uri: string) => ResourceAccess;

/** The caller's rights; everything for the runtime's own work. */
export function mayOf({ workspace, caller }: Pick<CommandScope, "workspace" | "caller">): May {
  if (!caller) return () => "admin";
  const may = workspace.require(Access).of({ caller });
  return (uri) => may(addressOf(uri));
}

/** A folder whose storage is not mounted now shows only its name. */
const onBoth = (workspace: Workspace, pair: Pair, is: (uri: string) => boolean) => {
  const uris = pairsOf(workspace).uris(pair);
  return SIDES.every((side) => {
    const uri = uris[side];
    return uri === undefined || is(uri);
  });
};
export const seesPair = (workspace: Workspace, may: May, pair: Pair) =>
  onBoth(workspace, pair, (uri) => may(uri) !== "hidden");
export const writes = (may: May, uri: string) => ["write", "admin"].includes(may(uri));
export const changesPair = (workspace: Workspace, may: May, pair: Pair) =>
  onBoth(workspace, pair, (uri) => writes(may, uri));
