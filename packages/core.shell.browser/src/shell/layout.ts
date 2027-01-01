// An application's initial layout, opened by the page (statewalker-platform#340): each view's
// command runs, in order, and the surface it shows is placed in the view's dock area.

import type { LayoutView } from "@statewalker/core.sdk";
import type { ViewPlace } from "@statewalker/core.sdk/views";

type Zone = NonNullable<LayoutView["zone"]>;

/** How long the page's start waits for one thing that may hang on a storage (ms), and for each
 * view of the layout after one that was late. A storage may need its person first (a locked vault
 * asks for its password), and nothing asks them before the page is drawn. */
export const PATIENCE = 2000;
const LATER = 500;

/** What `work` gives, or undefined when it takes longer than `patience`; it goes on by itself. */
export async function soon<T>(work: Promise<T>, patience = PATIENCE): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((done) => {
    timer = setTimeout(() => done(undefined), patience);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** Opens `layout`: runs each view's command through `run` and places the surface it shows with
 * `place`. A view of a fragment the runtime does not run (not in `fragments`) is skipped; one
 * that fails is reported and skipped, and one that takes long is not waited for (it is placed when
 * it is there), so the page still starts. Returns the surfaces opened in time. */
export async function openLayout(
  layout: readonly LayoutView[],
  fragments: readonly string[],
  run: (command: string, args: Record<string, unknown>) => Promise<unknown>,
  place: (surfaceId: string, at: Zone | readonly ViewPlace[]) => void,
): Promise<string[]> {
  const open = async (view: LayoutView): Promise<string | null> => {
    try {
      const shown = (await run(view.command, view.args ?? {})) as { surfaceId?: string } | null;
      if (!shown?.surfaceId) return null;
      const { place: wishes, zone } = view;
      if (wishes) place(shown.surfaceId, "length" in wishes ? wishes : [wishes]);
      else if (zone) place(shown.surfaceId, zone);
      return shown.surfaceId;
    } catch (error) {
      console.error(`the layout's ${view.command} did not open:`, error);
      return null;
    }
  };
  const opened: string[] = [];
  let patience = PATIENCE;
  for (const view of layout) {
    const fragment = view.command.slice(0, view.command.lastIndexOf("/"));
    if (!fragments.includes(fragment)) continue;
    const surfaceId = await soon(open(view), patience);
    if (surfaceId) opened.push(surfaceId);
    else if (surfaceId === undefined) {
      console.warn(`the layout's ${view.command} takes long: the page starts without it`);
      patience = LATER;
    }
  }
  return opened;
}
