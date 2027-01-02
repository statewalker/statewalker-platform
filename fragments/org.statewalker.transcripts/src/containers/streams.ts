// Sound without a container: MP3, AAC (ADTS) and FLAC, one frame after the other.

import { parseAdtsHeader } from "@ts-audio/aac";
import { parseFlacFrameHeader, parseFlacStreamInfo } from "@ts-audio/flac";
import { mp3SideInfoLength, parseMp3Header } from "@ts-audio/mp3";
import { ascii, type Bytes, type Container, type Cursor, Unreadable, viewOf } from "./track.js";

/** Where the sound begins after the tags that stand before it. */
export async function afterTags(bytes: Bytes): Promise<number> {
  let at = 0;
  for (;;) {
    const head = await bytes.read(at, 10);
    if (head.length < 10 || ascii(head, 0, 3) !== "ID3") return at;
    const [a = 0, b = 0, c = 0, d = 0] = head.subarray(6, 10);
    at += 10 + ((a & 127) << 21) + ((b & 127) << 14) + ((c & 127) << 7) + (d & 127);
    if ((head[5] ?? 0) & 16) at += 10;
  }
}

interface Frame {
  size: number;
  samples: number;
  sampleRate: number;
  channels: number;
}
type HeaderOf = (bytes: Uint8Array, at: number) => Frame | undefined;

const mp3Frame: HeaderOf = (bytes, at) => {
  const head = parseMp3Header(bytes, at);
  return head && head.layer === 3 && head.frameLength > 4
    ? {
        size: head.frameLength,
        samples: head.samples,
        sampleRate: head.sampleRate,
        channels: head.channels,
      }
    : undefined;
};
const RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
];
const adtsFrame: HeaderOf = (bytes, at) => {
  // the layer, which is 0 here, tells it from an MP3's frame
  const aac = bytes[at] === 0xff && ((bytes[at + 1] ?? 0) & 0xf6) === 0xf0;
  const head = aac ? parseAdtsHeader(bytes, at) : null;
  const sampleRate = RATES[head?.samplingFrequencyIndex ?? 15];
  return head && sampleRate && head.frameLength > 7
    ? {
        size: head.frameLength,
        samples: 1024,
        sampleRate,
        channels: head.channelConfiguration || 2,
      }
    : undefined;
};

/** So far junk is passed over in search of a frame. */
const JUNK = 1024 * 1024;

/** The next frame from `at` that another follows, or the file's end. */
async function frameFrom(bytes: Bytes, header: HeaderOf, from: number) {
  for (let at = from; at < bytes.size && at - from < JUNK; ) {
    const part = await bytes.read(at, 16 * 1024);
    for (let i = 0; i + 10 <= part.length; i++) {
      const its = header(part, i);
      if (!its) continue;
      const next = at + i + its.size;
      if (next > bytes.size) return undefined;
      if (next === bytes.size) return { at: at + i, its };
      if (header(await bytes.read(next, 16), 0)?.sampleRate === its.sampleRate)
        return { at: at + i, its };
      // the tag at the end of an MP3
      if (bytes.size - next <= 4096) return { at: at + i, its };
    }
    if (part.length < 16) return undefined;
    at += part.length - 15;
  }
  return undefined;
}

async function framed(
  bytes: Bytes,
  codec: "mp3" | "aac",
  header: HeaderOf,
): Promise<(Container & { start: number }) | undefined> {
  let start = await afterTags(bytes);
  const first = await frameFrom(bytes, header, start);
  if (!first) return undefined;
  const { sampleRate, channels, samples } = first.its;
  start = first.at;
  let seconds: number | undefined;
  if (codec === "mp3") {
    // the first frame of most MP3s holds no sound but says how many follow
    const frame = await bytes.read(start, first.its.size);
    const head = parseMp3Header(frame, 0);
    const at = head ? 4 + (head.hasCrc ? 2 : 0) + mp3SideInfoLength(head) : 0;
    if (["Xing", "Info"].includes(ascii(frame, at, 4))) {
      const view = viewOf(frame);
      if (view.getUint32(at + 4) & 1) seconds = (view.getUint32(at + 8) * samples) / sampleRate;
      start += first.its.size;
    }
  }
  return {
    start: first.at,
    track: { codec, sampleRate, channels },
    ...(seconds ? { seconds } : {}),
    async *packets(from?: Cursor) {
      let at = from?.at ?? start;
      for (;;) {
        const head = await bytes.read(at, 16);
        let its = header(head, 0);
        if (!its) {
          const next = await frameFrom(bytes, header, at);
          if (!next) return;
          ({ at, its } = next);
        }
        const data = await bytes.read(at, its.size);
        if (data.length < its.size) return;
        yield { at, data };
        at += its.size;
      }
    },
  };
}
export const mp3 = (bytes: Bytes) => framed(bytes, "mp3", mp3Frame);
export const adts = (bytes: Bytes) => framed(bytes, "aac", adtsFrame);

/** The most a frame of FLAC takes: 65,535 samples of 8 channels, 32 bits each. */
const FRAME = 2 * 1024 * 1024;

export async function flac(bytes: Bytes): Promise<Container> {
  let at = (await afterTags(bytes)) + 4;
  let info: Uint8Array | undefined;
  for (let last = false; !last; ) {
    const head = await bytes.read(at, 4);
    if (head.length < 4) throw new Unreadable("damaged", "a FLAC file without sound");
    last = ((head[0] ?? 0) & 128) > 0;
    const size = viewOf(head).getUint32(0) & 0xffffff;
    if (((head[0] ?? 0) & 127) === 0) info = (await bytes.read(at + 4, size)).slice();
    at += 4 + size;
  }
  if (!info || info.length < 34) throw new Unreadable("damaged", "a FLAC file without a head");
  const start = at;
  const { sampleRate, channels, totalSamples } = parseFlacStreamInfo(info);
  if (!sampleRate) throw new Unreadable("damaged", "a FLAC file without a rate");
  /** A frame says no length: it goes to the next head whose check is right. */
  const next = async (from: number) => {
    for (let size = 64 * 1024; ; size *= 4) {
      const part = await bytes.read(from, size);
      for (let i = 11; i + 16 <= part.length; i++)
        if (
          part[i] === 0xff &&
          ((part[i + 1] ?? 0) & 0xfe) === 0xf8 &&
          parseFlacFrameHeader(part, i)
        )
          return from + i;
      if (from + part.length >= bytes.size) return bytes.size;
      if (size >= FRAME) throw new Unreadable("damaged", "a FLAC frame without an end");
    }
  };
  return {
    track: { codec: "flac", sampleRate, channels, description: info },
    ...(Number(totalSamples) ? { seconds: Number(totalSamples) / sampleRate } : {}),
    async *packets(from) {
      let at = from?.at ?? start;
      while (at < bytes.size) {
        const end = await next(at);
        const data = await bytes.read(at, end - at);
        if (!parseFlacFrameHeader(data, 0)) return;
        yield { at, data };
        at = end;
      }
    },
  };
}
