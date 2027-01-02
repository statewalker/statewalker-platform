// Files of map tiles, PMTiles and MBTiles, as layers: nothing of them is copied. A tile is read out of
// its file by ranges in the runtime half, which reaches every storage; the server part, which the page
// asks for it, has checked who asks.

import { failed, nameOf, type Workspace } from "@statewalker/core.sdk";
import { type Stamp, type Stored, stampOf } from "@statewalker/geo.shape-tiles";
import { NotTiles, openTiles, type Read, type TileFile } from "@statewalker/geo.tile-archives";
import { FileContent } from "@statewalker/system.files/api";
import type { Description, GeoBox, Made, Opened } from "./api.js";

/** So many files are kept open. */
const OPEN = 6;
/** So long a file is believed to be as it was, in ms: a map asks for dozens of tiles at once. */
const STILL = 2000;

interface Held {
  stamp: string;
  looked: number;
  its: Promise<TileFile>;
}
/** Those that are open, by the runtime's id: the server part's question names only that. */
const runtimes = new Map<string, { workspace: Workspace; open: Map<string, Held> }>();

/** The runtime answers for its files from now on; answers what ends it. */
export function serve(workspace: Workspace): () => void {
  const own = { workspace, open: new Map<string, Held>() };
  runtimes.set(workspace.id, own);
  return () => {
    if (runtimes.get(workspace.id) === own) runtimes.delete(workspace.id);
  };
}

export const readerOf =
  ({ files, path }: Stored): Read =>
  async (start, length) => {
    const bytes = new Uint8Array(length);
    let had = 0;
    for await (const chunk of files.read(path, { start, length })) {
      const part = chunk.subarray(0, length - had);
      bytes.set(part, had);
      had += part.length;
      if (had === length) break;
    }
    return bytes.subarray(0, had);
  };

/** The file as it is now; undefined when there is none. Throws `NotTiles` for one that is broken. */
async function opened(workspace: Workspace, file: string, anew: boolean) {
  const open = runtimes.get(workspace.id)?.open ?? new Map<string, Held>();
  const held = open.get(file);
  if (held && !anew && Date.now() - held.looked < STILL)
    return { stamp: held.stamp, tiles: await held.its };
  const content = workspace.resource(file).require(FileContent);
  const now: Stamp | undefined = await stampOf(content);
  if (!now) {
    open.delete(file);
    return undefined;
  }
  const same = open.get(file);
  const next: Held =
    same?.stamp === now.stamp
      ? same
      : { stamp: now.stamp, looked: 0, its: openTiles(readerOf(content), now.size) };
  next.looked = Date.now();
  open.delete(file);
  open.set(file, next);
  next.its.catch((e) => {
    // what its storage did not give is asked for again
    if (!(e instanceof NotTiles) && open.get(file) === next) open.delete(file);
  });
  for (const old of open.keys()) {
    if (open.size <= OPEN) break;
    open.delete(old);
  }
  return { stamp: next.stamp, tiles: await next.its };
}

const TILE = "tile";
/** What the server part asks the runtime half with. */
export const question = (
  runtime: string,
  file: string,
  { z, x, y }: { z: number; x: number; y: number },
): [op: string, args: unknown[]] => [TILE, [runtime, file, z, x, y]];
/** A tile of a file, for the server part. `null`: there is none. */
export type Given = { bytes: Uint8Array; type: string } | null;
export async function answer(op: string, args: unknown[]): Promise<Given> {
  const [runtime, file, z, x, y] = args as [string, string, number, number, number];
  const own = op === TILE ? runtimes.get(runtime) : undefined;
  if (!own) throw new Error(`Nothing answers "${op}" here`);
  try {
    const its = await opened(own.workspace, file, false);
    const bytes = await its?.tiles.tile(z, x, y);
    return its && bytes ? { bytes, type: its.tiles.type } : null;
  } catch (e) {
    if (e instanceof NotTiles) return null;
    throw e;
  }
}

/** A number of its own for each content: what was seen of another is asked for anew. */
function numberOf(stamp: string): number {
  let n = 0x811c9dc5;
  for (let i = 0; i < stamp.length; i++) n = Math.imul(n ^ stamp.charCodeAt(i), 0x01000193);
  return n >>> 0;
}
/** HTML as the words in it: it is a stranger's. */
export const wordsIn = (html: string) =>
  html
    // a pattern that begins at each of very many signs takes very long
    .slice(0, 2000)
    .replace(/<[^>]*>/g, " ")
    .replace(/&copy;|&#169;/gi, "©")
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;|\s+/gi, " ")
    .trim()
    .slice(0, 500);

/** The file's tiles, or why there are none. */
async function found(workspace: Workspace, file: string) {
  const name = nameOf(file);
  try {
    return (await opened(workspace, file, true)) ?? failed("not-found", { file: name });
  } catch (e) {
    if (e instanceof NotTiles) return failed("no-tiles", { file: name, reason: e.message });
    throw e;
  }
}
const NONE = { points: 0, lines: 0, areas: 0 };

export async function openedTiles(
  workspace: Workspace,
  file: string,
  /** Where its tiles are asked for. */
  at: () => Promise<string>,
): Promise<Opened | Exclude<Awaited<ReturnType<typeof found>>, { stamp: string }>> {
  const its = await found(workspace, file);
  if (!("stamp" in its)) return its;
  const { vector, layers, zooms, box, attribution } = its.tiles;
  const credits = attribution && wordsIn(attribution);
  const made: Made = { pictures: !vector, layers, from: zooms[0], ...(credits && { credits }) };
  return {
    ...{ ...NONE, tiles: await at(), deepest: zooms[1], box: [...box] as GeoBox },
    ...{ rev: numberOf(its.stamp), recent: [], made },
  };
}

export async function describedTiles(workspace: Workspace, file: string) {
  const its = await found(workspace, file);
  if (!("stamp" in its)) return its;
  const { vector, layers, zooms, box, name, attribution } = its.tiles;
  const credits = attribution && wordsIn(attribution);
  const about: Description = {
    ...{ file, count: 0, ...NONE, box: [...box] as GeoBox, fields: [] },
    tiles: {
      ...{ kind: vector ? "vector" : "pictures", from: zooms[0], to: zooms[1], layers },
      ...(name && { name }),
      ...(credits && { credits }),
    },
  };
  return about;
}
