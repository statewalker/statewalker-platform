// The fonts and icons that the maps' styles name, copied once to the server with their licenses. The
// 256 files of a font are one big file here: a table of where each is, then each after the other.

import type { BigFiles, WorkflowStep } from "@statewalker/core.sdk";
import { hashOf } from "./archives.js";
import type { World } from "./source.js";

/** Where Protomaps publishes them. */
export const PUBLIC_ASSETS = "https://protomaps.github.io/basemaps-assets";
/** Another set than this has another name here. */
const SET = "assets/v4";
export const FONTS = [
  "Noto Sans Regular",
  "Noto Sans Medium",
  "Noto Sans Italic",
  "Noto Sans Devanagari Regular v1",
];
const RANGES = 256;
const TABLE = RANGES * 8;
const SPRITES = ["light", "dark", "white", "grayscale", "black"].flatMap((flavor) =>
  ["", "@2x"].flatMap((scale) => ["json", "png"].map((type) => `${flavor}${scale}.${type}`)),
);
const AT_ONCE = 32;

const DATA_LICENSE = `The base maps are made from OpenStreetMap, © OpenStreetMap contributors, under the
Open Database License (https://www.openstreetmap.org/copyright), by Protomaps
(https://protomaps.com), and from Natural Earth (public domain).
The styles are those of Protomaps' basemaps, under the BSD 3-Clause License.
`;
const ICONS_LICENSE = `The icons are made from Tangram's (https://github.com/tangrams/icons).

The MIT License (MIT)

Copyright (c) 2017 Mapzen

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial
portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
`;

const encoder = new TextEncoder();
const DONE = `${SET}/done`;

/** A file of theirs; undefined when there is none of that name. */
async function fetched(url: string, signal?: AbortSignal): Promise<Uint8Array | undefined> {
  const silent = AbortSignal.timeout(30_000);
  const response = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, silent]) : silent,
  });
  if (response.status === 404) {
    await response.body?.cancel();
    return undefined;
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`${new URL(url).host} answered ${response.status}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

/** `work` for each, some at once, answered in their order. */
async function each<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await work(items[i] as T);
      }
    }),
  );
  return out;
}

/** A font's files in one. */
export function packed(files: readonly (Uint8Array | undefined)[]): Uint8Array {
  const size = files.reduce((n, f) => n + (f?.length ?? 0), TABLE);
  const out = new Uint8Array(size);
  const table = new DataView(out.buffer);
  let at = TABLE;
  files.forEach((file, i) => {
    if (!file) return;
    table.setUint32(i * 8, at, true);
    table.setUint32(i * 8 + 4, file.length, true);
    out.set(file, at);
    at += file.length;
  });
  return out;
}

/** The steps that copy them, where they are not here yet. */
export async function copyAssets(
  files: BigFiles,
  step: WorkflowStep,
  from: string,
  signal?: AbortSignal,
): Promise<void> {
  const again = {
    retries: { limit: 8, delay: 1000, backoff: "exponential" as const },
    timeout: "5 minutes" as const,
  };
  if (await step.do("fonts: here?", again, async () => !!(await files.head(DONE)))) return;
  const base = from.replace(/\/+$/, "");
  for (const font of FONTS)
    await step.do(`fonts: ${font}`, again, async () => {
      const folder = `${base}/fonts/${encodeURIComponent(font)}`;
      const all = await each(
        Array.from({ length: RANGES }, (_, i) => i * 256),
        (at) => fetched(`${folder}/${at}-${at + 255}.pbf`, signal),
      );
      if (!all.some(Boolean)) throw new Error(`${new URL(base).host} has no font ${font}`);
      await files.put(`${SET}/fonts/${font}`, packed(all));
    });
  await step.do("icons", again, async () => {
    const all = await each(SPRITES, (name) => fetched(`${base}/sprites/v4/${name}`, signal));
    if (!all.some(Boolean)) throw new Error(`${new URL(base).host} has no icons`);
    await each(
      SPRITES.flatMap((name, i) => (all[i] ? [[name, all[i] as Uint8Array] as const] : [])),
      ([name, bytes]) => files.put(`${SET}/sprites/${name}`, bytes),
    );
    const font = await fetched(`${base}/fonts/OFL.txt`, signal);
    if (!font) throw new Error(`${new URL(base).host} has no license of the fonts`);
    await files.put(`${SET}/licenses/fonts.txt`, font);
    await files.put(`${SET}/licenses/icons.txt`, encoder.encode(ICONS_LICENSE));
    await files.put(`${SET}/licenses/data.txt`, encoder.encode(DATA_LICENSE));
    await files.put(DONE, new Uint8Array([1]));
  });
}

const SOURCES = "assets/heights/";
/** Who measured the heights of a file, with the licenses: the list that is beside it. Each version of
 * a file has its own: regions that were copied from an older one may be here still. */
export async function copyHeightsSources(
  files: BigFiles,
  step: WorkflowStep,
  { url, version }: World,
  signal?: AbortSignal,
): Promise<void> {
  const retries = { limit: 8, delay: 1000, backoff: "exponential" as const };
  await step.do("sources", { retries, timeout: "5 minutes" }, async () => {
    const list = await fetched(new URL("attribution.json", url).href, signal);
    // a file of one's own may have none
    if (list) await files.put(`${SOURCES}${await hashOf(`${url} ${version}`)}.json`, list);
  });
}
/** All of them in one list, each once; undefined when there is none. */
export async function heightsSources(files: BigFiles): Promise<string | undefined> {
  const all = new Map<string, unknown>();
  for (const { name } of await files.list(SOURCES)) {
    const list = await files.read(name);
    try {
      const its: unknown = JSON.parse(new TextDecoder().decode(list));
      if (Array.isArray(its)) for (const one of its) all.set(JSON.stringify(one), one);
    } catch {
      // whatever stood beside somebody's own file
    }
  }
  return all.size ? JSON.stringify([...all.values()]) : undefined;
}

const tables = new WeakMap<BigFiles, Map<string, Promise<Uint8Array | undefined>>>();

/** The letters `range` (`0-255`) of a font, or of the first of several that is here. */
export async function glyphsOf(
  files: BigFiles,
  stack: string,
  range: string,
): Promise<Uint8Array | undefined> {
  const from = Number(/^(\d{1,5})-\d{1,5}$/.exec(range)?.[1] ?? Number.NaN);
  const font = stack.split(",").find((name) => FONTS.includes(name));
  if (!font || !(from % 256 === 0) || from / 256 >= RANGES) return undefined;
  const name = `${SET}/fonts/${font}`;
  const known = tables.get(files) ?? new Map<string, Promise<Uint8Array | undefined>>();
  tables.set(files, known);
  const asked = known.get(name) ?? files.read(name, { offset: 0, length: TABLE });
  known.set(name, asked);
  const table = await asked.catch(() => undefined);
  if (!table) {
    known.delete(name);
    return undefined;
  }
  const view = new DataView(table.buffer, table.byteOffset);
  const offset = view.getUint32(from / 32, true);
  const length = view.getUint32(from / 32 + 4, true);
  // letters that the font does not have
  if (!length) return new Uint8Array(0);
  return files.read(name, { offset, length });
}

/** An icon sheet or a license. */
export const spriteOf = (files: BigFiles, name: string) =>
  SPRITES.includes(name) ? files.read(`${SET}/sprites/${name}`) : undefined;
export const licenseOf = (files: BigFiles, name: string) =>
  ["fonts.txt", "icons.txt", "data.txt"].includes(name)
    ? files.read(`${SET}/licenses/${name}`)
    : undefined;
