// Where the map of the world is: Protomaps makes one each day and keeps it for a week. Those files can't
// be read from a web page, so a host in a browser takes the copy that Source Cooperative keeps, which is
// some months old.

import { type DownloadTexts, readSource, sourceOf } from "@statewalker/core.sdk/big-files";
import type { Read } from "./plan.js";

const BUILDS = "https://build-metadata.protomaps.dev/builds.json";
const DAILY = "https://build.protomaps.com";
const KEPT = "https://data.source.coop/protomaps/openstreetmap/v4.pmtiles";

/** The file as it is now. */
export interface World {
  url: string;
  /** Another file there is another version. */
  version: string;
  size: number;
}

/** Protomaps' newest, or the copy; or the one at `own`. Throws when none can be read. */
export async function findWorld(own?: string): Promise<World> {
  const at = async (url: string): Promise<World> => {
    const { size, version, ranges } = await sourceOf(url, AbortSignal.timeout(20_000));
    if (!ranges) throw new Error("It gives files as a whole only");
    return { url, version, size };
  };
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
