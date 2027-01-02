// WebM and Matroska: elements in elements; the sound stands in blocks between those of the picture,
// which are passed over.

import {
  ascii,
  type Bytes,
  type Codec,
  type Container,
  type Packet,
  type Track,
  Unreadable,
  viewOf,
} from "./track.js";

const ID = {
  ebml: 0x1a45dfa3,
  segment: 0x18538067,
  info: 0x1549a966,
  scale: 0x2ad7b1,
  duration: 0x4489,
  tracks: 0x1654ae6b,
  entry: 0xae,
  number: 0xd7,
  kind: 0x83,
  codec: 0x86,
  setup: 0x63a2,
  audio: 0xe1,
  rate: 0xb5,
  channels: 0x9f,
  bits: 0x6264,
  cluster: 0x1f43b675,
  time: 0xe7,
  simple: 0xa3,
  group: 0xa0,
  block: 0xa1,
};

/** A number of 1 to 8 bytes whose first bits say how many; `undefined` at the end. */
function vint(
  b: Uint8Array,
  at: number,
  keep: boolean,
): { value: number; size: number } | undefined {
  const first = b[at];
  if (!first) return undefined;
  const size = Math.clz32(first) - 23;
  if (at + size > b.length) return undefined;
  let value = keep ? first : first & (0xff >> size);
  let all = !keep && value === 0xff >> size;
  for (let i = 1; i < size; i++) {
    const its = b[at + i] ?? 0;
    if (its !== 255) all = false;
    value = value * 256 + its;
  }
  // all bits set: written while it was recorded, its size not known
  return { value: all ? Number.POSITIVE_INFINITY : value, size };
}

interface Element {
  id: number;
  start: number;
  end: number;
}
function element(b: Uint8Array, at: number, base = 0): Element | undefined {
  const id = vint(b, at, true);
  const size = id && vint(b, at + id.size, false);
  if (!id || !size) return undefined;
  const start = base + at + id.size + size.size;
  return { id: id.value, start, end: start + size.value };
}
function* elements(b: Uint8Array): Generator<Element> {
  for (let at = 0; at < b.length; ) {
    const its = element(b, at);
    if (!its) return;
    yield { ...its, end: Math.min(its.end, b.length) };
    at = its.end;
  }
}
const whole = (b: Uint8Array) => b.reduce((n, x) => n * 256 + x, 0);
const real = (b: Uint8Array) =>
  b.length === 4 ? viewOf(b).getFloat32(0) : b.length === 8 ? viewOf(b).getFloat64(0) : 0;

const CODECS: [RegExp, Codec][] = [
  [/^A_OPUS/, "opus"],
  [/^A_VORBIS/, "vorbis"],
  [/^A_AAC/, "aac"],
  [/^A_MPEG\/L3/, "mp3"],
  [/^A_FLAC/, "flac"],
  [/^A_PCM\/(INT\/LIT|FLOAT)/, "pcm"],
];

function trackOf(entry: Uint8Array): { number: number; track?: Track; name: string } | undefined {
  let [number, kind, name] = [0, 0, ""];
  let setup: Uint8Array | undefined;
  let [sampleRate, channels, bits] = [8000, 1, 16];
  for (const { id, start, end } of elements(entry)) {
    const its = entry.subarray(start, end);
    if (id === ID.number) number = whole(its);
    if (id === ID.kind) kind = whole(its);
    if (id === ID.codec) name = ascii(its).replace(/\0/g, "");
    if (id === ID.setup) setup = its.slice();
    if (id === ID.audio)
      for (const inner of elements(its)) {
        const value = its.subarray(inner.start, inner.end);
        if (inner.id === ID.rate) sampleRate = real(value);
        if (inner.id === ID.channels) channels = whole(value);
        if (inner.id === ID.bits) bits = whole(value);
      }
  }
  if (kind !== 2) return undefined;
  const codec = CODECS.find(([its]) => its.test(name))?.[1];
  if (!codec) return { number, name };
  const sample = name.includes("FLOAT") ? "f32" : bits === 24 ? "s24" : bits === 32 ? "s32" : "s16";
  return {
    number,
    name,
    track: {
      codec,
      sampleRate: codec === "opus" ? 48000 : sampleRate,
      channels,
      ...(setup ? { description: setup } : {}),
      ...(codec === "pcm" ? { sample } : {}),
    },
  };
}

/** The packets in a block after its head: one, or several "laced" together. */
function laced(data: Uint8Array, how: number): Uint8Array[] {
  if (!how) return [data];
  const count = (data[0] ?? 0) + 1;
  let at = 1;
  const sizes: number[] = [];
  if (how === 2) {
    const size = Math.floor((data.length - 1) / count);
    for (let i = 0; i < count; i++) sizes.push(size);
  } else {
    for (let i = 0; i < count - 1; i++) {
      if (how === 1) {
        let size = 0;
        let its = 255;
        while (its === 255 && at < data.length) {
          its = data[at++] ?? 0;
          size += its;
        }
        sizes.push(size);
      } else {
        const its = vint(data, at, false);
        if (!its) return [];
        at += its.size;
        // the first is a size, those after it how much they differ
        sizes.push(i ? (sizes[i - 1] ?? 0) + its.value - (2 ** (7 * its.size - 1) - 1) : its.value);
      }
    }
    sizes.push(data.length - at - sizes.reduce((a, b) => a + b, 0));
  }
  return sizes.map((size) => {
    const its = data.slice(at, at + Math.max(0, size));
    at += size;
    return its;
  });
}

/** The largest head, and the largest block of sound. */
const HEAD = 16 * 1024 * 1024;

export async function matroska(bytes: Bytes): Promise<Container> {
  const next = async (at: number) => element(await bytes.read(at, 12), 0, at);
  const head = await next(0);
  const segment = head?.id === ID.ebml ? await next(head.end) : undefined;
  if (segment?.id !== ID.segment) throw new Unreadable("damaged", "WebM without a segment");
  let scale = 1e6;
  let long = 0;
  let found: { number: number; track: Track } | undefined;
  let other: string | undefined;
  let first = 0;
  for (let at = segment.start; at < bytes.size && !first; ) {
    const its = await next(at);
    if (!its) break;
    if (its.id === ID.cluster) first = at;
    else if (its.id === ID.info || its.id === ID.tracks) {
      if (its.end - its.start > HEAD) throw new Unreadable("damaged", "WebM with too large a head");
      const data = await bytes.read(its.start, its.end - its.start);
      for (const { id, start, end } of elements(data)) {
        const part = data.subarray(start, end);
        if (id === ID.scale) scale = whole(part);
        if (id === ID.duration) long = real(part);
        if (id === ID.entry && !found) {
          const track = trackOf(part);
          if (track?.track) found = { number: track.number, track: track.track };
          else other ??= track?.name;
        }
      }
    }
    at = its.end;
  }
  if (!found)
    throw new Unreadable(other ? "unknown-sound" : "no-sound", other && `WebM with ${other}`);
  const { number, track } = found;
  const tick = scale / 1e9;

  async function* packets(from = first): AsyncGenerator<Packet> {
    let cluster = from;
    let time = 0;
    /** Of a block, when it is one of the sound. */
    const sound = async (start: number, end: number): Promise<Packet[]> => {
      const head = await bytes.read(start, 12);
      const its = vint(head, 0, false);
      if (!its || its.value !== number || end - start > HEAD) return [];
      const at = its.size;
      const offset = viewOf(head).getInt16(at);
      const how = ((head[at + 2] ?? 0) >> 1) & 3;
      const data = (await bytes.read(start + at + 3, end - start - at - 3)).slice();
      return laced(data, how).map((data, i) => ({
        at: cluster,
        ...(i ? {} : { time: Math.max(0, (time + offset) * tick) }),
        data,
      }));
    };
    // clusters and what is in them on one level: one of unknown size ends where the next begins
    for (let at = from; at < bytes.size; ) {
      const its = await next(at);
      if (!its) return;
      if (its.id === ID.cluster) {
        cluster = at;
        at = its.start;
        continue;
      }
      if (its.id === ID.group) {
        at = its.start;
        continue;
      }
      if (its.id === ID.time && its.end - its.start > 8)
        throw new Unreadable("damaged", "WebM with a time too long");
      if (its.id === ID.time) time = whole(await bytes.read(its.start, its.end - its.start));
      if (its.id === ID.simple || its.id === ID.block) yield* await sound(its.start, its.end);
      at = its.end;
    }
  }
  return {
    track,
    ...(long ? { seconds: long * tick } : {}),
    packets: (from) => packets(from?.at),
  };
}
