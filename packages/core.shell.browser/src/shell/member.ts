// What this page's member may do on its runtime, for the menus: an item whose command asks for more
// is left out (statewalker-platform#651). The runtime refuses the command all the same; this only
// says so before it is asked. Their level comes with their own view (the workbench's dialogs view).

import type { CommandAccess } from "@statewalker/core.sdk";
import { levelCovers } from "@statewalker/core.sdk/access";
import { DIALOGS_VIEW_PREFIX } from "@statewalker/system.workbench/api";
import type { ClientStub, RunOutcome } from "@statewalker/webrun-views";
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

/** Runs `again` once the page's member, who only read, may write. What a view was opened with says
 * which of its fields may be written, and is never sent again: typing into one opened before would
 * be refused as `stale` and lost. The page starts again, with its tabs and places. */
export function onMayWrite(client: ClientStub, again: () => void): () => void {
  let was = memberOf(client).level;
  const stop = client.onChange(() => {
    const { level } = memberOf(client);
    if (!level || level === was) return;
    const promoted = was === "read";
    was = level;
    if (promoted) {
      stop();
      again();
    }
  });
  return stop;
}

/** The level of the page's member, followed as it changes. */
export function useLevel(client: ClientStub): CommandAccess | undefined {
  const subscribe = useCallback((changed: () => void) => client.onChange(changed), [client]);
  return useSyncExternalStore(subscribe, () => memberOf(client).level);
}

/** The member's own view, once it is here. */
export function useMemberView(client: ClientStub): string | undefined {
  const subscribe = useCallback((changed: () => void) => client.onChange(changed), [client]);
  return useSyncExternalStore(subscribe, () => memberOf(client).view);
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

const refused = new Set<() => void>();
/** Hears that the runtime refused what the person just asked for, since they only read. */
export function onRefused(listener: () => void): () => void {
  refused.add(listener);
  return () => refused.delete(listener);
}

/** What the page's views tell the runtime by themselves, as they are drawn or come to the front. */
const TOLD = new Set(["activate", "scroll", "own", "check", "fill"]);

/** An action a member only reading may not run is answered with a refusal, which the views leave to
 * the page: it tells the person (`onRefused`), when a click or a key of theirs asked for it. */
export function tellRefused(action: string, answer: Promise<RunOutcome>): Promise<RunOutcome> {
  const event = globalThis.window?.event;
  if (!event?.isTrusted || TOLD.has(action)) return answer;
  void answer.then(
    (outcome) => {
      if ("refusal" in outcome && outcome.refusal === "not-writable")
        for (const tell of refused) tell();
    },
    () => undefined,
  );
  return answer;
}
