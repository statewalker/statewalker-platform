// An application's initial layout, opened by the page (statewalker-platform#340): each view's
// command runs, in order, and the surface it shows is placed in the view's dock area.

import type { LayoutView } from "@statewalker/core.sdk";
import type { ViewPlace } from "@statewalker/core.sdk/views";

type Zone = NonNullable<LayoutView["zone"]>;

/** Opens `layout`: runs each view's command through `run` and places the surface it shows with
 * `place`. A view of a fragment the runtime does not run (not in `fragments`) is skipped; one
 * that fails is reported and skipped, so the page still starts. Returns the surfaces opened. */
export async function openLayout(
  layout: readonly LayoutView[],
  fragments: readonly string[],
  run: (command: string, args: Record<string, unknown>) => Promise<unknown>,
  place: (surfaceId: string, at: Zone | readonly ViewPlace[]) => void,
): Promise<string[]> {
  const opened: string[] = [];
  for (const view of layout) {
    const fragment = view.command.slice(0, view.command.lastIndexOf("/"));
    if (!fragments.includes(fragment)) continue;
    try {
      const shown = (await run(view.command, view.args ?? {})) as { surfaceId?: string } | null;
      if (!shown?.surfaceId) continue;
      const { place: wishes, zone } = view;
      if (wishes) place(shown.surfaceId, "length" in wishes ? wishes : [wishes]);
      else if (zone) place(shown.surfaceId, zone);
      opened.push(shown.surfaceId);
    } catch (error) {
      console.error(`the layout's ${view.command} did not open:`, error);
    }
  }
  return opened;
}
