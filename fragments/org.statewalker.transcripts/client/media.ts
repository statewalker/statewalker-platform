// A file as an address a `<video>` can play, however large it is. The player is in a frame of this
// origin, whose ServiceWorker (src/assets/player-worker.js) asks this page for the ranges that the
// browser wants, and the page reads them as its member: nothing of the session is in an address, and
// it is the same on a server and in the browser itself. Where a browser allows no ServiceWorker (a
// page over plain http) the file is loaded whole, up to `WHOLE`.

import type { ResourceContent } from "@statewalker/core.sdk/client";
import { ID } from "../src/api.js";

/** One range is so large at most: a click far into a video waits for no more than that. */
const PART = 1024 * 1024;
/** The largest file that is loaded whole. */
const WHOLE = 512 * 1024 * 1024;

export class TooLarge extends Error {}

const assetOf = (name: string) => new URL(`./${ID}/assets/${name}`, import.meta.url).href;
/** The page of the player's frame. */
export const framePage = () => assetOf("player.html");

let registered: Promise<boolean> | undefined;
/** Whether the frame's ServiceWorker runs: a frame opened from then on is its own. */
export function streams(): Promise<boolean> {
  registered ??= (async () => {
    const workers = globalThis.navigator?.serviceWorker as ServiceWorkerContainer | undefined;
    if (!workers) return false;
    const its = await workers.register(assetOf("player-worker.js"));
    const worker = its.active ?? its.waiting ?? its.installing;
    if (!worker) return false;
    return new Promise<boolean>((resolve) => {
      const look = () => {
        if (worker.state === "activated") resolve(true);
        else if (worker.state === "redundant") resolve(false);
      };
      worker.addEventListener("statechange", look);
      look();
    });
  })().catch(() => false);
  return registered;
}

interface Source {
  uri: string;
  type: string;
  content: ResourceContent;
}
type Asked = { media: string; start: number; end?: number };

/** The address of the file in `frame`, and what takes it back. `loaded` hears how much of it is
 * there, in hundredths, where it is loaded whole. */
export async function addressOf(
  frame: Window,
  { uri, type, content }: Source,
  loaded: (percent: number) => void,
): Promise<{ url: string; close(): void }> {
  const workers = (frame.navigator as Navigator | undefined)?.serviceWorker as
    | ServiceWorkerContainer
    | undefined;
  const { range } = content;
  if (range && workers?.controller) {
    const id = crypto.randomUUID();
    const answer = async ({ data, ports }: MessageEvent<Asked>) => {
      if (data?.media !== id) return;
      const { start, end = Number.POSITIVE_INFINITY } = data;
      const part = await range(uri, start, Math.min(end - start + 1, PART)).catch(() => undefined);
      ports[0]?.postMessage({ ...part, type });
    };
    workers.addEventListener("message", answer as unknown as (event: Event) => void);
    workers.startMessages();
    return {
      url: new URL(`media/${id}`, framePage()).href,
      close: () =>
        workers.removeEventListener("message", answer as unknown as (event: Event) => void),
    };
  }
  const url = URL.createObjectURL(new Blob(await whole(uri, content, loaded), { type }));
  return { url, close: () => URL.revokeObjectURL(url) };
}

/** All of a file, part by part: a browser keeps the parts of a blob on the disk. */
async function whole(
  uri: string,
  content: ResourceContent,
  loaded: (percent: number) => void,
): Promise<BlobPart[]> {
  if (!content.range) {
    const bytes = await content.read(uri);
    if (!bytes) throw new Error(`No content at ${uri}`);
    return [bytes as BlobPart];
  }
  const parts: BlobPart[] = [];
  for (let at = 0; ; ) {
    const part = await content.range(uri, at, 4 * PART);
    if (!part) throw new Error(`No content at ${uri}`);
    if (part.size > WHOLE) throw new TooLarge();
    if (part.bytes.length) parts.push(new Blob([part.bytes as BlobPart]));
    at += part.bytes.length;
    loaded(Math.floor((100 * at) / (part.size || 1)));
    if (at >= part.size || !part.bytes.length) return parts;
  }
}
