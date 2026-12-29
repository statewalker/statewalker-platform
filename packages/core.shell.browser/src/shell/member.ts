// What this page's member may do on its runtime, for the menus: an item whose command asks for more
// is left out (statewalker-platform#651). The runtime refuses the command all the same; this only
// says so before it is asked. Their level comes with their own view (the workbench's dialogs view).

import type { CommandAccess } from "@statewalker/core.sdk";
import { levelCovers } from "@statewalker/core.sdk/access";
import { DIALOGS_VIEW_PREFIX } from "@statewalker/system.workbench/api";
import type { ClientStub } from "@statewalker/webrun-views";
import { useCallback, useSyncExternalStore } from "react";

export interface PageMember {
  /** Their own view, once it is here. */
  view?: string;
  /** Unknown until then: nothing is left out. */
  level?: CommandAccess;
}

/** The page's member, from what its connection was sent. */
export function memberOf(client: ClientStub): PageMember {
  const view = client.surfaceIds?.().find((id) => id.startsWith(DIALOGS_VIEW_PREFIX));
  const level = view && (client.model(view)?.level as CommandAccess | null | undefined);
  return { ...(view ? { view } : {}), ...(level ? { level } : {}) };
}

/** The level of the page's member, followed as it changes. */
export function useLevel(client: ClientStub): CommandAccess | undefined {
  const subscribe = useCallback((changed: () => void) => client.onChange(changed), [client]);
  return useSyncExternalStore(subscribe, () => memberOf(client).level);
}

/** Those of `items` whose command somebody of `level` may run. */
export const allowed = <T extends { access?: CommandAccess }>(
  items: readonly T[] | undefined,
  level: CommandAccess | undefined,
): T[] => (items ?? []).filter((i) => !level || !i.access || levelCovers(level, i.access));

/** `allowed`, for the page's member. */
export const useAllowed = <T extends { access?: CommandAccess }>(
  client: ClientStub,
  items: readonly T[] | undefined,
): T[] => allowed(items, useLevel(client));
