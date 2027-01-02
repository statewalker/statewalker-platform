// The base maps in the store, and what is drawn of them. Each is a file `regions/<id>.pmtiles` that
// never changes; what is known of it is noted with the file, so every application of the server sees
// the same ones. A note `loading/<id>` stands for one that is on its way.

import type { BigFileInfo, BigFiles } from "@statewalker/core.sdk";
import { PMTiles, type Source as TileSource } from "pmtiles";
import type { Box, Region } from "./api.js";
import { contains, touches } from "./world.js";

export const REGIONS = "regions/";
export const LOADING = "loading/";
export const PLANS = ".plans/";
export const fileOf = (id: string) => `${REGIONS}${id}.pmtiles`;
const noteOf = (id: string) => `${LOADING}${id}`;

/** What is noted of a base map. */
export interface Noted {
  name: string;
  box: Box;
  detail: number;
  tiles: number;
  made: string;
}
export const noted = ({ name, box, detail, tiles, made }: Noted): Record<string, string> => ({
  // a store takes plain letters only
  name: encodeURIComponent(name),
  box: box.join(","),
  detail: String(detail),
  tiles: String(tiles),
  made,
});
/** Notes that a base map is on its way, before its job begins, and then with the job. */
export const noteLoading = (files: BigFiles, id: string, note: Noted, bytes: number, job = "") =>
  files.put(noteOf(id), new Uint8Array([1]), { ...noted(note), bytes: String(bytes), job });
/** What was on its way is here, or given up. */
export const forgetLoading = (files: BigFiles, id: string) => files.delete(noteOf(id));
/** The same, by the job that brought it. */
export async function forgetJob(files: BigFiles, job: string): Promise<void> {
  const its = (await files.list(LOADING)).filter((note) => note.metadata.job === job);
  await files.delete(its.map((note) => note.name));
}

const readNote = ({ metadata: m }: BigFileInfo): Noted => ({
  name: decodeURIComponent(m.name ?? ""),
  box: (m.box ?? "").split(",").map(Number) as Box,
  detail: Number(m.detail),
  tiles: Number(m.tiles),
  made: m.made ?? "",
});

/** Whether its note is there: a file deleted while the store lists it comes without. */
const isNoted = ({ metadata: m }: BigFileInfo) => !!m.box && !!m.detail;

/** A download that was not heard of for so long is over, in ms: its host went away. */
const LONG = 3 * 86_400_000;
/** And one whose job did not begin. */
const SOON = 300_000;
/** So long what the store has is believed, in ms: another application may add or delete. */
const FRESH = 20_000;

/** The same region of the same data has the same id, whoever asks for it. */
export async function idOf(box: Box, detail: number, version: string): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([box, detail, version]));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash.subarray(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

export class Archives {
  #ready: { at: number; regions: Region[]; rev: string } | undefined;
  #open = new Map<string, PMTiles>();
  constructor(private readonly files: BigFiles) {}

  /** What is here now; `anew`: whatever was believed. */
  async ready(anew = false): Promise<{ regions: Region[]; rev: string }> {
    if (!anew && this.#ready && Date.now() - this.#ready.at < FRESH) return this.#ready;
    const regions = (await this.files.list(REGIONS)).filter(isNoted).map(
      (file): Region => ({
        id: file.name.slice(REGIONS.length, -".pmtiles".length),
        ...readNote(file),
        bytes: file.size,
        state: "ready",
      }),
    );
    // the nearest look first, then the newest data
    regions.sort((a, b) => b.detail - a.detail || b.made.localeCompare(a.made));
    for (const id of this.#open.keys())
      if (!regions.some((r) => r.id === id)) this.#open.delete(id);
    const rev = (await idOf([0, 0, 0, 0], 0, regions.map((r) => r.id).join())).slice(0, 8);
    this.#ready = { at: Date.now(), regions, rev };
    return this.#ready;
  }

  /** Those on their way, by whomever. */
  async loading(): Promise<Region[]> {
    const notes = await this.files.list(LOADING);
    return notes
      .filter(isNoted)
      .filter((n) => Date.now() - n.uploaded.getTime() < (n.metadata.job ? LONG : SOON))
      .map((n) => ({
        id: n.name.slice(LOADING.length),
        ...readNote(n),
        bytes: Number(n.metadata.bytes),
        state: "loading" as const,
        ...(n.metadata.job ? { job: n.metadata.job } : {}),
      }));
  }

  /** One that has all of `box`, as near as `detail`, with data of the day `made` or of a later one. */
  async having(box: Box, detail: number, made: string): Promise<Region | undefined> {
    const { regions } = await this.ready(true);
    return regions.find((r) => r.detail >= detail && r.made >= made && contains(r.box, box));
  }

  /** The tile; `null`: there is nothing at that place; undefined: no base map has it. */
  async tile(z: number, x: number, y: number): Promise<Uint8Array | null | undefined> {
    const { regions } = await this.ready();
    for (const { id, box, detail } of regions) {
      if (z > detail || !touches(box, z, x, y)) continue;
      const tile = await this.#archive(id).getZxy(z, x, y);
      return tile ? new Uint8Array(tile.data) : null;
    }
    return undefined;
  }

  #archive(id: string): PMTiles {
    let open = this.#open.get(id);
    if (!open) {
      const name = fileOf(id);
      const source: TileSource = {
        getKey: () => id,
        getBytes: async (offset, length) => {
          const bytes = await this.files.read(name, { offset, length });
          if (!bytes) {
            this.#ready = undefined;
            this.#open.delete(id);
            throw new Error(`${name} is not there any more`);
          }
          return { data: bytes.buffer };
        },
      };
      open = new PMTiles(source);
      this.#open.set(id, open);
    }
    return open;
  }
}
