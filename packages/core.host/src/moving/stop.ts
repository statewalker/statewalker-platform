// Stopping every object of an application, at either end of a move.

import type { RuntimeParts } from "../parts.js";
import { checkArrival } from "./check.js";
import {
  type MovedObjects,
  type MoveLog,
  type MoveNote,
  MoveRefused,
  type MovingHost,
} from "./host.js";

/** How many times the list of parts is made again, when the application made another meanwhile. */
const LISTS = 3;

/** The objects that went through the last move of `note`'s application here. The other side must hear
 * of those it has no more (a fragment's, deleted with its data): it still holds them as moved. */
export const movedBefore = (host: MovingHost, note: MoveNote | undefined): Set<string> =>
  new Set(note && host.moves.get(note.moveId)?.objects);

/** Stops everything the application is made of; `note` is kept before, with the move's id. What it
 * made after `parts` listed it shows in the stopped databases: then all go on, and it is listed
 * again. */
export async function stopAll(
  host: MovingHost,
  log: MoveLog,
  note: MoveNote,
  parts: () => Promise<RuntimeParts>,
): Promise<{ parts: RuntimeParts; moved: MovedObjects }> {
  const earlier = movedBefore(host, note.before);
  for (let n = 0; n < LISTS; n++) {
    const its = await parts();
    const moveId = n ? `${note.moveId}.${n}` : note.moveId;
    await log.put({ ...note, moveId });
    try {
      const moved = await host.moves.stop(
        moveId,
        [
          ...its.objects.map(({ kind, name }) => ({ binding: kind.toUpperCase(), name })),
          ...its.workflows,
          ...earlier,
        ],
        { to: note.to },
      );
      const named = new Set<string>();
      const missing = await checkArrival(host, its, moved.objects, earlier, named);
      const objects = moved.objects.map((o) => (named.has(o.cellKey) ? o : { ...o, files: [] }));
      if (!missing.length) return { parts: its, moved: { ...moved, objects } };
    } catch (e) {
      await cancelHere(host, moveId);
      throw e;
    }
    await cancelHere(host, moveId);
  }
  throw new MoveRefused(409, "The application is too busy to move now: try again in a while");
}

/** Undoes a move here, if it began. */
export async function cancelHere(host: MovingHost, moveId: string): Promise<void> {
  if (host.moves.get(moveId)) await host.moves.cancel(moveId);
}
