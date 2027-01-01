// What a picture file holds beside its pixels: how it is to be turned, its colour profile, and what
// the camera and programs wrote of it. Each format packs its parts in its own way.

import type { Format } from "./job.js";

const ascii = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, at + length));
const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
export const joined = (parts: readonly Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
};
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** What a file is by its first bytes. */
export function formatOf(bytes: Uint8Array): Format | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (PNG.every((b, i) => bytes[i] === b)) return "png";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "webp";
  return undefined;
}

/** What is known of a picture before its pixels are read. */
export interface Said {
  width: number;
  height: number;
  /** How it is to be turned and mirrored (EXIF, 1 to 8). */
  turn: number;
  /** Its colour profile (ICC). */
  profile?: Uint8Array;
  /** Several pictures, one after the other. */
  moving: boolean;
  /** How many numbers a pixel of a JPEG has. */
  colours?: number;
}

/** Undefined when its parts can't be followed. */
export const saidOf = (bytes: Uint8Array, format: Format): Promise<Said | undefined> | undefined =>
  ({ jpeg: jpegSaid, png: pngSaid, webp: webpSaid })[format](bytes);

/** The same file without all that is beside its pixels, but for its turn and its colour profile.
 * Its pixels stay as they are packed. */
export function cleaned(bytes: Uint8Array, format: Format, { turn }: Said): Uint8Array | undefined {
  return { jpeg: cleanJpeg, png: cleanPng, webp: cleanWebp }[format](bytes, turn);
}

/** An EXIF block that says how the picture is to be turned, and nothing else. */
const turnOnly = (turn: number) =>
  Uint8Array.of(
    ...[0x4d, 0x4d, 0, 42, 0, 0, 0, 8],
    ...[0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0],
    ...[0, 0, 0, 0],
  );

/** How an EXIF block (from its "II" or "MM") says the picture is to be turned. */
function turnIn(block: Uint8Array): number | undefined {
  const at = viewOf(block);
  if (at.byteLength < 8) return undefined;
  const little = at.getUint16(0) === 0x4949;
  const first = at.getUint32(4, little);
  if (first + 2 > at.byteLength) return undefined;
  const count = at.getUint16(first, little);
  for (let i = 0, entry = first + 2; i < count && entry + 12 <= at.byteLength; i++, entry += 12)
    if (at.getUint16(entry, little) === 0x0112) {
      const turn = at.getUint16(entry + 8, little);
      return turn >= 1 && turn <= 8 ? turn : undefined;
    }
  return undefined;
}

// ---- JPEG ----

const EXIF = "Exif\0\0";
const ICC = "ICC_PROFILE\0";
interface Segment {
  mark: number;
  /** All of it, its mark too; a scan goes on to the end of its pixels. */
  from: number;
  end: number;
}
/** The parts of a JPEG up to its end mark; what follows, such as a second picture, is no part. */
function* segments(bytes: Uint8Array): Generator<Segment> {
  const view = viewOf(bytes);
  let at = 2;
  while (at < bytes.length) {
    while (at < bytes.length && !(bytes[at] === 0xff && (bytes[at + 1] ?? 0xff) !== 0xff)) at++;
    if (at + 4 > bytes.length) return;
    const mark = bytes[at + 1] as number;
    if (mark === 0xd9) return;
    if (mark <= 1 || (mark >= 0xd0 && mark <= 0xd8)) {
      at += 2;
      continue;
    }
    const length = view.getUint16(at + 2);
    if (length < 2) return;
    let end = Math.min(bytes.length, at + 2 + length);
    if (mark === 0xda)
      for (; end < bytes.length; end++) {
        const next = bytes[end + 1] ?? 0;
        if (bytes[end] === 0xff && next !== 0 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7))
          break;
      }
    yield { mark, from: at, end };
    at = end;
  }
}

async function jpegSaid(bytes: Uint8Array): Promise<Said | undefined> {
  const view = viewOf(bytes);
  let said: Said | undefined;
  let turn = 1;
  const profile: [number, Uint8Array][] = [];
  for (const { mark, from, end } of segments(bytes)) {
    if (mark === 0xe1 && ascii(bytes, from + 4, 6) === EXIF)
      turn = turnIn(bytes.subarray(from + 10, end)) ?? turn;
    if (mark === 0xe2 && ascii(bytes, from + 4, 12) === ICC)
      profile.push([bytes[from + 16] as number, bytes.subarray(from + 18, end)]);
    // the frames; c4, c8 and cc are tables
    if (!said && mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
      if (from + 10 > end) return undefined;
      const [height, width] = [view.getUint16(from + 5), view.getUint16(from + 7)];
      said = { width, height, turn: 1, moving: false, colours: bytes[from + 9] as number };
    }
    if (mark === 0xda) break;
  }
  if (!said) return undefined;
  const parts = profile.sort(([a], [b]) => a - b).map(([, part]) => part);
  return { ...said, turn, ...(parts.length ? { profile: joined(parts) } : {}) };
}

const segment = (mark: number, ...parts: Uint8Array[]) => {
  const size = 2 + parts.reduce((sum, p) => sum + p.length, 0);
  return joined([Uint8Array.of(0xff, mark, size >> 8, size & 0xff), ...parts]);
};
const text = (its: string) => Uint8Array.from(its, (c) => c.charCodeAt(0));

function cleanJpeg(bytes: Uint8Array, turn: number): Uint8Array | undefined {
  const kept: Uint8Array[] = [];
  let scan = false;
  for (const { mark, from, end } of segments(bytes)) {
    const kind = ascii(bytes, from + 4, 5);
    if (mark === 0xda) scan = true;
    // these say how the colours are meant; the first may hold a small picture, which goes
    if (mark === 0xe0 && kind === "JFIF\0" && end - from >= 18)
      kept.push(segment(mark, bytes.subarray(from + 4, from + 16), new Uint8Array(2)));
    else if (mark === 0xee && kind === "Adobe" && end - from >= 16)
      kept.push(segment(mark, bytes.subarray(from + 4, from + 16)));
    else if (mark === 0xe2 && ascii(bytes, from + 4, 12) === ICC)
      kept.push(bytes.subarray(from, end));
    else if (!(mark >= 0xe0 && mark <= 0xef) && mark !== 0xfe) kept.push(bytes.subarray(from, end));
  }
  if (!scan) return undefined;
  const turned = turn > 1 ? [segment(0xe1, text(EXIF), turnOnly(turn))] : [];
  return joined([Uint8Array.of(0xff, 0xd8), ...turned, ...kept, Uint8Array.of(0xff, 0xd9)]);
}

/** A JPEG with a colour profile. */
export function jpegWith(bytes: Uint8Array, profile: Uint8Array): Uint8Array {
  const room = 65_533 - 14;
  const count = Math.ceil(profile.length / room);
  if (count > 255) return bytes;
  const parts = Array.from({ length: count }, (_, i) =>
    segment(
      0xe2,
      text(ICC),
      Uint8Array.of(i + 1, count),
      profile.subarray(i * room, (i + 1) * room),
    ),
  );
  return joined([bytes.subarray(0, 2), ...parts, bytes.subarray(2)]);
}

// ---- PNG ----

/** A chunk: its kind, its data, and all of it. */
function* chunks(
  bytes: Uint8Array,
): Generator<{ kind: string; data: Uint8Array; all: Uint8Array }> {
  const view = viewOf(bytes);
  for (let at = PNG.length; at + 12 <= bytes.length; ) {
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > bytes.length) return;
    const kind = ascii(bytes, at + 4, 4);
    yield { kind, data: bytes.subarray(at + 8, end - 4), all: bytes.subarray(at, end) };
    if (kind === "IEND") return;
    at = end;
  }
}

/** The most a colour profile unpacks to: a small chunk can name a very large one. */
const PROFILE = 8 * 1024 * 1024;
async function through(
  bytes: Uint8Array,
  by: CompressionStream | DecompressionStream,
  most = Number.POSITIVE_INFINITY,
) {
  const parts: Uint8Array[] = [];
  let size = 0;
  const source = new Blob([bytes as BlobPart]).stream().pipeThrough(by as never);
  for await (const part of source as unknown as AsyncIterable<Uint8Array>) {
    size += part.length;
    if (size > most) return undefined;
    parts.push(part);
  }
  return joined(parts);
}
export const deflated = async (bytes: Uint8Array) =>
  (await through(bytes, new CompressionStream("deflate"))) as Uint8Array;

async function pngSaid(bytes: Uint8Array): Promise<Said | undefined> {
  let said: Said | undefined;
  for (const { kind, data } of chunks(bytes)) {
    if (kind === "IHDR" && data.length >= 13) {
      const view = viewOf(data);
      said = { width: view.getUint32(0), height: view.getUint32(4), turn: 1, moving: false };
    }
    if (!said) return undefined;
    if (kind === "acTL") said.moving = true;
    if (kind === "eXIf") said.turn = turnIn(data) ?? 1;
    if (kind === "iCCP") {
      const packed = data.subarray(data.indexOf(0) + 2);
      const profile = await through(packed, new DecompressionStream("deflate"), PROFILE).catch(
        () => undefined,
      );
      if (profile) said.profile = profile;
    }
  }
  return said;
}

/** The kinds of chunks that say how the pixels are read. */
const DRAWN = new Set(
  "IHDR PLTE tRNS IDAT IEND iCCP sRGB gAMA cHRM cICP mDCV cLLI sBIT pHYs bKGD acTL fcTL fdAT".split(
    " ",
  ),
);
function cleanPng(bytes: Uint8Array, turn: number): Uint8Array | undefined {
  const kept: Uint8Array[] = [];
  let ended = false;
  for (const { kind, data, all } of chunks(bytes)) {
    if (kind === "IDAT" && turn > 1 && !kept.some((c) => ascii(c, 4, 4) === "eXIf"))
      kept.push(chunk("eXIf", turnOnly(turn)));
    if (kind === "iCCP") {
      // it has a name of its own, which a program may have given
      const from = data.indexOf(0);
      kept.push(chunk("iCCP", text("icc\0"), data.subarray(from + 1)));
    } else if (DRAWN.has(kind)) kept.push(all);
    ended = kind === "IEND";
  }
  return ended ? joined([bytes.subarray(0, PNG.length), ...kept]) : undefined;
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
export function chunk(kind: string, ...parts: Uint8Array[]): Uint8Array {
  const body = joined([text(kind), ...parts]);
  const all = new Uint8Array(body.length + 8);
  all.set(body, 4);
  let crc = 0xffffffff;
  for (const byte of body) crc = (TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  const view = viewOf(all);
  view.setUint32(0, body.length - 4);
  view.setUint32(body.length + 4, (crc ^ 0xffffffff) >>> 0);
  return all;
}
export const pngOf = (parts: Uint8Array[]) => joined([Uint8Array.from(PNG), ...parts]);

// ---- WebP ----

interface Riff {
  kind: string;
  data: Uint8Array;
}
function riffs(bytes: Uint8Array): Riff[] {
  const view = viewOf(bytes);
  const all: Riff[] = [];
  for (let at = 12; at + 8 <= bytes.length; ) {
    const length = view.getUint32(at + 4, true);
    if (at + 8 + length > bytes.length) break;
    all.push({ kind: ascii(bytes, at, 4), data: bytes.subarray(at + 8, at + 8 + length) });
    at += 8 + length + (length % 2);
  }
  return all;
}
function riffOf(all: readonly Riff[]): Uint8Array {
  const parts = all.map(({ kind, data }) => {
    const head = new Uint8Array(8);
    head.set(text(kind));
    viewOf(head).setUint32(4, data.length, true);
    return joined([head, data, new Uint8Array(data.length % 2)]);
  });
  const body = joined([text("WEBP"), ...parts]);
  const head = new Uint8Array(8);
  head.set(text("RIFF"));
  viewOf(head).setUint32(4, body.length, true);
  return joined([head, body]);
}

/** Whether a WebP was written without loss. */
export const lossless = (bytes: Uint8Array): boolean =>
  riffs(bytes).some(({ kind }) => kind === "VP8L");

/** The size that the pixels' own part says. */
function sizeOf({
  kind,
  data,
}: Riff): { width: number; height: number; clear: boolean } | undefined {
  const view = viewOf(data);
  if (kind === "VP8 " && data.length >= 10)
    return {
      width: view.getUint16(6, true) & 0x3fff,
      height: view.getUint16(8, true) & 0x3fff,
      clear: false,
    };
  if (kind === "VP8L" && data.length >= 5) {
    const bits = view.getUint32(1, true);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
      clear: ((bits >> 28) & 1) === 1,
    };
  }
  return undefined;
}

async function webpSaid(bytes: Uint8Array): Promise<Said | undefined> {
  const all = riffs(bytes);
  const moving = all.some(({ kind }) => kind === "ANIM" || kind === "ANMF");
  const its = all.map(sizeOf).find(Boolean);
  if (!its && !moving) return undefined;
  const of = (kind: string) => all.find((its) => its.kind === kind)?.data;
  let exif = of("EXIF");
  // some programs write it as a JPEG has it
  if (exif && ascii(exif, 0, 6) === EXIF) exif = exif.subarray(6);
  const profile = of("ICCP");
  // the frames of a moving one may be smaller than it
  const head = moving ? of("VP8X") : undefined;
  const side = (at: number) =>
    head && head.length >= 10
      ? 1 + (viewOf(head).getUint16(at, true) | ((head[at + 2] as number) << 16))
      : 0;
  return {
    width: its?.width ?? side(4),
    height: its?.height ?? side(7),
    turn: (exif && turnIn(exif)) ?? 1,
    moving,
    ...(profile ? { profile } : {}),
  };
}

const SHOWN = new Set(["VP8 ", "VP8L", "ALPH", "ICCP", "ANIM", "ANMF"]);
const HAS = { profile: 0x20, clear: 0x10, exif: 0x08, moving: 0x02 };
/** A WebP of these parts, with the head that says which there are. */
function webpOf(parts: Riff[], turn: number): Uint8Array | undefined {
  const its = parts.map(sizeOf).find(Boolean);
  if (!its) return undefined;
  const has = (kind: string) => parts.some((p) => p.kind === kind);
  const plain = parts.length === 1 && turn === 1;
  if (plain) return riffOf(parts);
  const head = new Uint8Array(10);
  head[0] =
    (has("ICCP") ? HAS.profile : 0) |
    (has("ALPH") || its.clear ? HAS.clear : 0) |
    (turn > 1 ? HAS.exif : 0);
  const view = viewOf(head);
  const set = (at: number, n: number) => {
    view.setUint16(at, n & 0xffff, true);
    view.setUint8(at + 2, n >> 16);
  };
  set(4, its.width - 1);
  set(7, its.height - 1);
  return riffOf([
    { kind: "VP8X", data: head },
    ...parts.filter((p) => p.kind === "ICCP"),
    ...parts.filter((p) => p.kind !== "ICCP"),
    ...(turn > 1 ? [{ kind: "EXIF", data: turnOnly(turn) }] : []),
  ]);
}
function cleanWebp(bytes: Uint8Array, turn: number): Uint8Array | undefined {
  const all = riffs(bytes);
  if (all.some(({ kind }) => kind === "ANIM")) {
    // its frames are many: only the head says anew what there is
    const kept = all.filter(({ kind }) => SHOWN.has(kind) || kind === "VP8X");
    return riffOf(
      kept.map((its) => {
        if (its.kind !== "VP8X") return its;
        const data = its.data.slice();
        data[0] = (data[0] as number) & (HAS.profile | HAS.clear | HAS.moving);
        return { ...its, data };
      }),
    );
  }
  return webpOf(
    all.filter(({ kind }) => SHOWN.has(kind)),
    turn,
  );
}
/** A WebP with a colour profile. */
export const webpWith = (bytes: Uint8Array, profile: Uint8Array): Uint8Array =>
  webpOf(
    [
      { kind: "ICCP", data: profile },
      ...riffs(bytes).filter(({ kind }) => SHOWN.has(kind) && kind !== "ICCP"),
    ],
    1,
  ) ?? bytes;
