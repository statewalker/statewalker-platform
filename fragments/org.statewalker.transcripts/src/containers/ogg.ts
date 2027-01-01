// Ogg with Opus or Vorbis: pages of one stream, whose packets may go over several.

import { xiphLace } from "@ts-audio/ogg";
import { ascii, type Bytes, type Container, Unreadable, viewOf } from "./track.js";

interface Page {
  at: number;
  next: number;
  serial: number;
  /** It begins with the rest of a packet. */
  goesOn: boolean;
  parts: { data: Uint8Array; ends: boolean }[];
  granule: bigint;
}
const MOST = 27 + 255 + 255 * 255;

/** The page at `at`, or the next one after junk. */
async function pageAt(bytes: Bytes, at: number): Promise<Page | undefined> {
  const part = await bytes.read(at, MOST);
  for (let i = 0; i + 27 <= part.length; i++) {
    if (part[i] !== 0x4f || ascii(part, i, 4) !== "OggS") continue;
    const page = i ? await bytes.read(at + i, MOST) : part;
    const view = viewOf(page);
    const count = page[26] ?? 0;
    const parts: Page["parts"] = [];
    let [from, size] = [27 + count, 0];
    for (let n = 0; n < count; n++) {
      const its = page[27 + n] ?? 0;
      size += its;
      if (its === 255 && n < count - 1) continue;
      parts.push({ data: page.slice(from, from + size), ends: its < 255 });
      from += size;
      size = 0;
    }
    if (from > page.length) return undefined;
    return {
      at: at + i,
      next: at + i + from,
      serial: view.getUint32(14, true),
      goesOn: ((page[5] ?? 0) & 1) > 0,
      granule: view.getBigInt64(6, true),
      parts,
    };
  }
  return undefined;
}

/** The time of the last page, which says how long it is. */
async function lastGranule(bytes: Bytes, serial: number): Promise<number | undefined> {
  const tail = await bytes.read(Math.max(0, bytes.size - MOST), MOST);
  for (let i = tail.length - 27; i >= 0; i--)
    if (tail[i] === 0x4f && ascii(tail, i, 4) === "OggS") {
      const view = viewOf(tail);
      if (view.getUint32(i + 14, true) === serial) return Number(view.getBigInt64(i + 6, true));
    }
  return undefined;
}

export async function ogg(bytes: Bytes): Promise<Container> {
  /** The stream of sound: the first page of each says what it is. */
  let found: { serial: number; codec: "opus" | "vorbis" } | undefined;
  let other = "";
  let page = await pageAt(bytes, 0);
  for (; page && !found; page = page.parts.length ? await pageAt(bytes, page.next) : undefined) {
    const head = page.parts[0]?.data ?? new Uint8Array(0);
    if (ascii(head, 0, 8) === "OpusHead") found = { serial: page.serial, codec: "opus" };
    else if (ascii(head, 1, 6) === "vorbis") found = { serial: page.serial, codec: "vorbis" };
    else other ||= ascii(head, 0, 8).replace(/[^\w ]/g, "");
    if (found) break;
  }
  if (!found || !page) throw new Unreadable("unknown-sound", other ? `Ogg with ${other}` : "Ogg");
  const { serial, codec } = found;

  /** Its packets from a page on, each with the page it begins on. */
  async function* from(at: number) {
    let rest: { at: number; parts: Uint8Array[] } | undefined;
    for (let page = await pageAt(bytes, at); page; page = await pageAt(bytes, page.next)) {
      if (page.serial !== serial) continue;
      for (const [i, part] of page.parts.entries()) {
        if (i === 0 && page.goesOn) {
          // the rest of one that began before
          if (!rest) continue;
          rest.parts.push(part.data);
        } else {
          rest = { at: page.at, parts: [part.data] };
        }
        if (!part.ends) continue;
        const { parts, at } = rest as { at: number; parts: Uint8Array[] };
        rest = undefined;
        const data = new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer());
        yield { at, data };
      }
    }
  }

  const heads: Uint8Array[] = [];
  const count = codec === "opus" ? 2 : 3;
  for await (const { data } of from(page.at)) {
    heads.push(data);
    if (heads.length === count) break;
  }
  const [head] = heads;
  if (!head || heads.length < count) throw new Unreadable("damaged", "Ogg without its heads");
  const channels = head[codec === "opus" ? 9 : 11] ?? 1;
  const sampleRate = codec === "opus" ? 48000 : viewOf(head).getUint32(12, true);
  if (!sampleRate || !channels) throw new Unreadable("damaged", "Ogg without a rate");
  const granule = await lastGranule(bytes, serial);
  const start = page.at;
  return {
    track: { codec, sampleRate, channels, description: codec === "opus" ? head : xiphLace(heads) },
    ...(granule && granule > 0 ? { seconds: granule / sampleRate } : {}),
    async *packets(cursor) {
      let heads = cursor ? 0 : count;
      for await (const packet of from(cursor?.at ?? start)) {
        if (heads) heads--;
        else yield packet;
      }
    },
  };
}
