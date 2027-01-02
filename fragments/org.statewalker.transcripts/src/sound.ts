// The sound of a recording as the speech model takes it: one channel, 16,000 samples a second, in
// pieces of up to half a minute, each cut where it is quiet, so that no word is cut.

import { createAacDecoder } from "@ts-audio/aac";
import type { AudioPacketDecoder, DecodedAudioChunk } from "@ts-audio/core";
import { createFlacDecoder } from "@ts-audio/flac";
import { createMp3Decoder } from "@ts-audio/mp3";
import { createOpusDecoder } from "@ts-audio/opus";
import { createVorbisDecoder } from "@ts-audio/vorbis";
import {
  type Container,
  type Cursor,
  type Sample,
  SIZES,
  type Track,
  Unreadable,
} from "./containers/track.js";

export const RATE = 16_000;
/** The longest piece, in seconds: what the model hears at once. And the shortest that is cut off. */
export const LONGEST = 30;
const SHORTEST = 18;

// ---- samples as they are ----

function law(byte: number, a: boolean): number {
  const its = a ? byte ^ 0x55 : ~byte & 0xff;
  const exponent = (its >> 4) & 7;
  const mantissa = its & 15;
  const value = a
    ? exponent
      ? ((mantissa << 4) + 0x108) << (exponent - 1)
      : (mantissa << 4) + 8
    : (((mantissa << 3) + 0x84) << exponent) - 0x84;
  return ((its & 128 ? 1 : -1) * (a ? value : -value)) / 32768;
}
const SAMPLES: Record<Sample, (v: DataView, at: number) => number> = {
  u8: (v, at) => (v.getUint8(at) - 128) / 128,
  s16: (v, at) => v.getInt16(at, true) / 32768,
  s16be: (v, at) => v.getInt16(at) / 32768,
  s24: (v, at) => (v.getUint16(at, true) + v.getInt8(at + 2) * 65536) / 8388608,
  s24be: (v, at) => (v.getInt16(at) * 256 + v.getUint8(at + 2)) / 8388608,
  s32: (v, at) => v.getInt32(at, true) / 2147483648,
  f32: (v, at) => v.getFloat32(at, true),
  f64: (v, at) => v.getFloat64(at, true),
  alaw: (v, at) => law(v.getUint8(at), true),
  mulaw: (v, at) => law(v.getUint8(at), false),
};
function pcm({ sample = "s16", sampleRate, channels }: Track): AudioPacketDecoder {
  const size = SIZES[sample];
  const get = SAMPLES[sample];
  return {
    decode({ data }) {
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const length = Math.floor(data.length / size / channels);
      return {
        sampleRate,
        channels: Array.from({ length: channels }, (_, c) =>
          Float32Array.from({ length }, (_, i) => get(view, (i * channels + c) * size)),
        ),
      };
    },
  };
}

const DECODERS = {
  pcm,
  mp3: createMp3Decoder,
  aac: createAacDecoder,
  opus: createOpusDecoder,
  vorbis: createVorbisDecoder,
  flac: createFlacDecoder,
};
function decoderOf(track: Track): AudioPacketDecoder {
  const { codec, sampleRate, channels, description } = track;
  if (codec === "pcm") return pcm(track);
  return DECODERS[codec]({
    type: "audio",
    id: 1,
    index: 0,
    codec,
    sampleRate,
    channels,
    ...(description ? { codecDescription: description } : {}),
  });
}

// ---- another rate ----

/** Half the width of the filter, in the samples of the lower rate. */
const WIDTH = 16;
const STEPS = 64;

/** Brings one channel to `RATE`, piece after piece: what it gives is late by the filter's half. */
export function resampler(from: number) {
  const ratio = from / RATE;
  const scale = Math.max(1, ratio);
  const half = Math.ceil(WIDTH * scale);
  // a windowed sinc, `STEPS` places between two samples
  const table = new Float32Array((half + 1) * STEPS + 1);
  for (let i = 0; i < table.length; i++) {
    const x = i / STEPS / scale;
    const window = x < WIDTH ? 0.5 + 0.5 * Math.cos((Math.PI * x) / WIDTH) : 0;
    const y = Math.PI * x * 0.95;
    table[i] = ((x ? Math.sin(y) / y : 1) * window * 0.95) / scale;
  }
  let held: Float32Array = new Float32Array(half);
  /** Where the next sample is taken, in `held`. */
  let at = half;
  return (samples: Float32Array): Float32Array => {
    if (from === RATE) return samples;
    const all = new Float32Array(held.length + samples.length);
    all.set(held);
    all.set(samples, held.length);
    const out = new Float32Array(Math.max(0, Math.ceil((all.length - half - at) / ratio)));
    let n = 0;
    for (; n < out.length && at + half < all.length; n++, at += ratio) {
      const first = Math.ceil(at - half);
      let sum = 0;
      for (let i = first; i <= at + half; i++) {
        const place = Math.abs(at - i) * STEPS;
        const low = Math.floor(place);
        const a = table[low] ?? 0;
        sum += (all[i] ?? 0) * (a + ((table[low + 1] ?? 0) - a) * (place - low));
      }
      out[n] = sum;
    }
    const keep = Math.max(0, Math.floor(at) - half);
    held = all.slice(keep);
    at -= keep;
    return out.subarray(0, n);
  };
}

// ---- pieces ----

/** A piece of sound, from `start` to `end` seconds; `samples` is empty where nothing is to be heard. */
export interface Piece {
  start: number;
  end: number;
  samples: Float32Array;
  /** Where reading goes on after it. */
  next: Cursor;
}

const FRAME = RATE / 50;
/** What is quieter than this is silence: 56 dB below the loudest there can be. */
const SILENT = 1.6e-3;
/** Gaps of the file longer than this are kept as silence; shorter ones are its clock's. */
const GAP = 0.25;
/** So long before its place a decoder is started: the first packets may sound wrong. */
const BEFORE = 1;

const loudness = (samples: Float32Array, at: number, length: number) => {
  let sum = 0;
  const end = Math.min(samples.length, at + length);
  for (let i = at; i < end; i++) sum += (samples[i] ?? 0) ** 2;
  return Math.sqrt(sum / Math.max(1, end - at));
};

/** Where to cut: in the middle of the quietest 0.3 seconds, the later of two that are alike. */
function cutOf(samples: Float32Array): number {
  const frames = Math.floor(samples.length / FRAME);
  const loud = Float32Array.from({ length: frames }, (_, i) => loudness(samples, i * FRAME, FRAME));
  let [best, least] = [frames, Number.POSITIVE_INFINITY];
  for (let i = SHORTEST * 50; i + 15 <= frames; i++) {
    let sum = 0;
    for (let k = 0; k < 15; k++) sum += loud[i + k] ?? 0;
    if (sum <= least * 1.02) [best, least] = [i + 7, Math.min(sum, least)];
  }
  return best * FRAME;
}

/** Leaves out the silence before and after; nothing is left of one that is all silent. */
function trimmed(samples: Float32Array): { from: number; samples: Float32Array } {
  const frames = Math.ceil(samples.length / FRAME);
  const heard = (i: number) => loudness(samples, i * FRAME, FRAME) > SILENT;
  let [first, last] = [0, frames - 1];
  while (first < frames && !heard(first)) first++;
  if (first === frames) return { from: 0, samples: new Float32Array(0) };
  while (!heard(last)) last--;
  const from = Math.max(0, first - 10) * FRAME;
  return { from, samples: samples.slice(from, Math.min(samples.length, (last + 11) * FRAME)) };
}

/** The pieces of a recording, from a place on. */
export async function* pieces({ track, packets }: Container, from?: Cursor): AsyncGenerator<Piece> {
  const decoder = decoderOf(track);
  let rate = 0;
  let resample: ReturnType<typeof resampler> | undefined;
  /** What waits to be cut, and its time. */
  let held: Float32Array[] = [];
  let length = 0;
  let start = from?.time ?? 0;
  /** When the recording begins, by its own times. */
  let first = from?.first ?? 0;
  /** The places read from lately, the last one before `start` first. */
  const marks: Cursor[] = [];
  /** The time of the next packet. */
  let time = from?.at !== undefined ? (from as Resume).read : 0;
  let broken = 0;
  let decoded = 0;

  const add = (samples: Float32Array, at: number) => {
    // what was heard before is left out
    const early = Math.round((start - at) * RATE) + length;
    const its = early > 0 && !length ? samples.subarray(Math.min(early, samples.length)) : samples;
    if (!its.length) return;
    held.push(its);
    length += its.length;
  };
  const piece = (all: Float32Array, cut: number): Piece => {
    const end = start + cut / RATE;
    while (marks[1] && marks[1].time <= end - BEFORE) marks.shift();
    const { from, samples } = trimmed(all.subarray(0, cut));
    const mark = marks[0] ?? { at: 0, time: 0 };
    const next: Resume = { at: mark.at, read: mark.time, time: end, ...(first ? { first } : {}) };
    return { start: start + from / RATE, end, samples, next };
  };
  const joined = () => {
    const all = new Float32Array(length);
    let at = 0;
    for (const its of held) {
      all.set(its, at);
      at += its.length;
    }
    return all;
  };
  function* ready() {
    while (length >= LONGEST * RATE) {
      const all = joined();
      const cut = cutOf(all.subarray(0, LONGEST * RATE));
      const its = piece(all, cut);
      held = [all.slice(cut)];
      length = all.length - cut;
      start = its.end;
      yield its;
    }
  }
  const take = (chunk: DecodedAudioChunk | null) => {
    const [first, ...others] = chunk?.channels ?? [];
    if (!chunk || !first?.length) return;
    if (chunk.sampleRate !== rate || !resample) {
      if (!(chunk.sampleRate >= 4000 && chunk.sampleRate <= 400_000))
        throw new Unreadable("damaged", `sound at ${chunk.sampleRate}`);
      rate = chunk.sampleRate;
      resample = resampler(rate);
    }
    const mono = first.slice();
    for (const other of others)
      for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] ?? 0) + (other[i] ?? 0);
    if (others.length)
      for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] ?? 0) / (others.length + 1);
    add(resample(mono), time);
    time += first.length / rate;
    decoded++;
  };

  for await (const packet of packets(from && { at: from.at, time: (from as Resume).read })) {
    if (packet.time !== undefined) {
      const gap = packet.time - time;
      if (Math.abs(gap) > GAP) {
        // one may begin later than at 0: a part of a longer one, or the sound of a film
        if (!decoded && !from) first = start = Math.max(0, packet.time);
        else if (gap > 0 && packet.time > start) {
          // silence of a few hours at most
          const silence = Math.min(gap, 6 * 3600);
          for (let passed = 0; passed < silence; passed += LONGEST) {
            const part = Math.min(silence - passed, LONGEST);
            add(new Float32Array(Math.round(part * RATE)), time + passed);
            yield* ready();
          }
        }
        time = packet.time;
      }
    }
    if (marks.at(-1)?.at !== packet.at) marks.push({ at: packet.at, time });
    try {
      take(decoder.decode({ data: packet.data, timestamp: time, isKeyframe: true, trackId: 1 }));
      broken = 0;
    } catch (e) {
      if (e instanceof Unreadable) throw e;
      // a packet may be damaged, or all of them not what this decoder reads
      if (++broken > 50 && !decoded) throw new Unreadable("unknown-sound", String(e));
    }
    yield* ready();
  }
  try {
    take(decoder.flush?.() ?? null);
  } catch {}
  yield* ready();
  if (!decoded && !from) throw new Unreadable(broken ? "damaged" : "no-sound");
  if (length) yield piece(joined(), length);
}

/** A place with the time at which reading starts, a little before the time from which it counts. */
interface Resume extends Cursor {
  read: number;
}
