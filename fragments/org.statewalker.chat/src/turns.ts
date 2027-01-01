// A message's turn as a session's view shows it while it runs: for the view's own `send`, and for a
// message sent with no page waiting for its answer (`AskNew`).

import type { Ctx } from "@statewalker/core.sdk";
import { streamKey, TurnStreams, throttled } from "@statewalker/fragment.assistant/api";
import { type Mode, SendMessage, type Unsent } from "./api.js";
import { takeStopped, whose } from "./stopped.js";

export const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** The messages of a session's view that got no answer, oldest first. */
export const unsentOf = (data: Record<string, unknown>) => (data.unsent ?? []) as Unsent[];

/** Sends `text` to the session `id` and writes what its view shows of it in `data`: `show` says so
 * as the turn goes, and its caller once it has ended. Never fails: the view says why. */
export async function turnIn(
  ctx: Ctx,
  { id, text, mode }: { id: string; text: string; mode?: Mode },
  data: Record<string, unknown>,
  show: () => Promise<void>,
): Promise<void> {
  data.stopped = false;
  takeStopped(ctx, id);
  const stream = streamKey();
  const shown = throttled(show);
  const stop = ctx.workspace.registry.has(TurnStreams.id)
    ? ctx.get(TurnStreams).listen(stream, whose(ctx), (events) => {
        data.current = events;
        shown.push();
      })
    : () => {};
  data.busy = true;
  await show();
  try {
    await ctx.runtime.run(SendMessage, { id, text, stream, ...(mode ? { mode } : {}) });
    data.status = "";
    data.stopped = takeStopped(ctx, id);
  } catch (e) {
    data.status = failure(e);
    // kept, to send again or remove: its text is nowhere else
    if (text.trim())
      data.unsent = [...unsentOf(data), { id: stream, text, ...(mode ? { mode } : {}) }];
  } finally {
    stop();
    shown.stop();
    // the turn is in `events` now (the reload after it), written once
    data.current = null;
    data.busy = false;
  }
}
