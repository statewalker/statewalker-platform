// What a container gives: one track of sound, as packets for its decoder. Each has a place to start
// from again (`Cursor`), so that a long recording is read a part at a time, and a host that restarts
// goes on where it was.

import type { RangeFile } from "@statewalker/fragment.ocr/ranges-worker";

export type Codec = "pcm" | "mp3" | "aac" | "opus" | "vorbis" | "flac";

export interface Track {
  codec: Codec;
  sampleRate: number;
  channels: number;
  /** What the decoder is set up with, as Matroska keeps it. */
  description?: Uint8Array;
  /** Of `pcm`: how a sample is written. */
  sample?: Sample;
}
export type Sample =
  | "u8"
  | "s16"
  | "s24"
  | "s32"
  | "f32"
  | "f64"
  | "alaw"
  | "mulaw"
  | "s16be"
  | "s24be";

/** The bytes of a sample. */
export const SIZES: Record<Sample, number> = {
  u8: 1,
  s16: 2,
  s16be: 2,
  s24: 3,
  s24be: 3,
  s32: 4,
  f32: 4,
  f64: 8,
  alaw: 1,
  mulaw: 1,
};

/** Where to start from: an address the container understands, and its time in seconds. */
export interface Cursor {
  at: number;
  time: number;
  /** When the recording begins, where that is not 0. */
  first?: number;
}
export interface Packet {
  /** Reading can start again here; several packets may share one, and the first of them counts. */
  at: number;
  /** Its time, where the file says so; else it follows the one before. */
  time?: number;
  data: Uint8Array;
}
export interface Container {
  track: Track;
  /** How long it is, where the file says so. */
  seconds?: number;
  packets(from?: Cursor): AsyncGenerator<Packet>;
}

/** Why a file gives no sound: said to the person. */
export type Trouble = "no-sound" | "unknown-sound" | "damaged";
export class Unreadable extends Error {
  constructor(
    readonly reason: Trouble,
    readonly detail = "",
  ) {
    super(detail ? `${reason}: ${detail}` : reason);
  }
}

/** The most that is read at once: a file may say any size of its parts. */
export const MOST = 64 * 1024 * 1024;

/** Reads a file in blocks, and keeps the last few: what is asked for is mostly the next. */
export class Bytes {
  readonly #blocks = new Map<number, Promise<Uint8Array>>();
  readonly size: number;
  constructor(
    readonly file: RangeFile,
    readonly block = 256 * 1024,
  ) {
    this.size = file.size;
  }

  #get(n: number): Promise<Uint8Array> {
    let its = this.#blocks.get(n);
    if (!its) {
      its = this.file.get(n * this.block, Math.min(this.size, (n + 1) * this.block));
      its.catch(() => undefined);
      if (this.#blocks.size >= 4) this.#blocks.delete(this.#blocks.keys().next().value as number);
    } else this.#blocks.delete(n);
    this.#blocks.set(n, its);
    return its;
  }

  /** `length` bytes from `at`, fewer at the file's end. */
  async read(at: number, length: number): Promise<Uint8Array> {
    const end = Math.min(this.size, at + length);
    if (end - at > MOST) throw new Unreadable("damaged", "a part too large");
    if (at < 0 || end <= at) return new Uint8Array(0);
    const [first, last] = [Math.floor(at / this.block), Math.floor((end - 1) / this.block)];
    if (last - first > 2) return this.file.get(at, end);
    if (first === last) {
      const block = await this.#get(first);
      return block.subarray(at - first * this.block, end - first * this.block);
    }
    const out = new Uint8Array(end - at);
    for (let n = first; n <= last; n++) {
      const block = await this.#get(n);
      const from = Math.max(at, n * this.block);
      const to = Math.min(end, (n + 1) * this.block);
      out.set(block.subarray(from - n * this.block, to - n * this.block), from - at);
    }
    return out;
  }
}

export const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
export const ascii = (b: Uint8Array, at = 0, length = b.length - at) =>
  String.fromCharCode(...b.subarray(at, at + length));
