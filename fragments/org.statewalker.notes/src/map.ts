// The map of links around a note: the notes it is linked with, whichever of the two links, and those
// they are linked with in turn. Only files the caller may read are on it.

import type { Ctx } from "@statewalker/core.sdk";
import { isNote } from "@statewalker/system.files/addresses";
import type { MapNote } from "./api.js";
import { leads, placeOf, read, uriOf } from "./links.js";

/** How far from the note, and the most notes answered. */
const STEPS = 2;
const MAX_NOTES = 60;

export async function mapOf(ctx: Ctx, uri: string) {
  const place = await placeOf(ctx.workspace, uri);
  const { root, path: note } = place;
  const { files, rows } = await read(ctx, [place]);
  const led = leads(files, root);
  const notes = new Set(files.filter(isNote));
  const near = new Map<string, Set<string>>();
  const join = (a: string, b: string) => {
    const its = near.get(a);
    if (its) its.add(b);
    else near.set(a, new Set([b]));
  };
  for (const [from, { links }] of rows)
    for (const link of links) {
      const to = led(link, from);
      if (!to || to === from || !notes.has(to)) continue;
      join(from, to);
      join(to, from);
    }
  const placed = new Map([[note, 0]]);
  const found: MapNote[] = [{ uri: uriOf(root, note), steps: 0 }];
  let more = false;
  // a Map is walked in the order it is filled: the nearest first
  for (const [path] of placed) {
    const { steps } = found[placed.get(path) ?? 0] as MapNote;
    if (steps === STEPS) break;
    for (const next of [...(near.get(path) ?? [])].sort()) {
      if (placed.has(next)) continue;
      if (found.length >= MAX_NOTES) {
        more = true;
        break;
      }
      placed.set(next, found.length);
      found.push({ uri: uriOf(root, next), steps: steps + 1 });
    }
  }
  const links: { from: number; to: number }[] = [];
  for (const [path, from] of placed)
    for (const next of near.get(path) ?? []) {
      const to = placed.get(next);
      if (to !== undefined && from < to) links.push({ from, to });
    }
  return { notes: found, links, more };
}
