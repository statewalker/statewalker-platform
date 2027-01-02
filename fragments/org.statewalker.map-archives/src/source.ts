// Where the map of the world is: Protomaps makes one each day and keeps it for a week. Those files can't
// be read from a web page, so a host in a browser takes the copy that Source Cooperative keeps, which is
// some months old. The heights are Mapterhorn's, and a copy of theirs is kept there too.

import { type DownloadTexts, readSource, sourceOf } from "@statewalker/core.sdk/big-files";
import type { Read } from "@statewalker/geo.tile-archives";

const BUILDS = "https://build-metadata.protomaps.dev/builds.json";
const DAILY = "https://build.protomaps.com";
const KEPT = "https://data.source.coop/protomaps/openstreetmap/v4.pmtiles";

const HEIGHTS = "https://download.mapterhorn.com/planet.pmtiles";
const KEPT_HEIGHTS = "https://data.source.coop/mapterhorn/mapterhorn/planet.pmtiles";

/** The file as it is now. */
export interface World {
  url: string;
  /** Another file there is another version. */
  version: string;
  size: number;
}

async function at(url: string): Promise<World> {
  const { size, version, ranges } = await sourceOf(url, AbortSignal.timeout(20_000));
  if (!ranges) throw new Error("It gives files as a whole only");
  return { url, version, size };
}

/** The heights of the whole world; or those at `own`. Throws when none can be read. */
export const findHeights = async (own?: string): Promise<World> =>
  own ? at(own) : at(HEIGHTS).catch(() => at(KEPT_HEIGHTS));

/** The day a file was put there, when its server says it. */
export async function dayOfFile(url: string): Promise<string> {
  const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(20_000) });
  const day = new Date(response.headers.get("last-modified") ?? "");
  return Number.isNaN(day.getTime()) ? "" : day.toISOString().slice(0, 10);
}

/** Protomaps' newest, or the copy; or the one at `own`. Throws when none can be read. */
export async function findWorld(own?: string): Promise<World> {
  if (own) return at(own);
  try {
    const response = await fetch(BUILDS, { signal: AbortSignal.timeout(20_000) });
    const builds = (await response.json()) as { key: string }[];
    const newest = builds
      .map(({ key }) => key)
      .filter((key) => /^\d{8}\.pmtiles$/.test(key))
      .sort()
      .at(-1);
    if (!newest) throw new Error("No build is there");
    return await at(`${DAILY}/${newest}`);
  } catch {
    return at(KEPT);
  }
}

/** Reads of it, as long as it is the same. A read that fails is made again, twice. */
export const readerOf =
  ({ url, version }: World, signal?: AbortSignal, texts?: DownloadTexts): Read =>
  async (offset, length) => {
    for (let tries = 1; ; tries++)
      try {
        return await readSource(url, { offset, length }, version, {
          ...(signal ? { signal } : {}),
          ...(texts ? { texts } : {}),
        });
      } catch (e) {
        if (tries === 3 || signal?.aborted) throw e;
      }
  };
