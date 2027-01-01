// WAV, also of more than 4 GB (RF64): samples as they are.

import { ascii, type Bytes, type Container, type Sample, Unreadable, viewOf } from "./track.js";

const SAMPLES: Record<string, Sample> = {
  "1:8": "u8",
  "1:16": "s16",
  "1:24": "s24",
  "1:32": "s32",
  "3:32": "f32",
  "3:64": "f64",
  "6:8": "alaw",
  "7:8": "mulaw",
};

export async function wav(bytes: Bytes): Promise<Container> {
  let format: { sample: Sample; channels: number; sampleRate: number; frame: number } | undefined;
  let large: number | undefined;
  for (let at = 12; at + 8 <= bytes.size; ) {
    const head = await bytes.read(at, 8);
    const name = ascii(head, 0, 4);
    const size = viewOf(head).getUint32(4, true);
    const start = at + 8;
    if (name === "ds64") large = Number(viewOf(await bytes.read(start, 16)).getBigUint64(8, true));
    if (name === "fmt ") {
      const fmt = viewOf(await bytes.read(start, Math.min(size, 40)));
      if (fmt.byteLength < 16) break;
      // an extensible one says further on what it is
      const kind = fmt.getUint16(0, true);
      const tag = kind === 0xfffe && fmt.byteLength >= 26 ? fmt.getUint16(24, true) : kind;
      const bits = fmt.getUint16(14, true);
      const sample = SAMPLES[`${tag}:${bits}`];
      const channels = fmt.getUint16(2, true);
      const sampleRate = fmt.getUint32(4, true);
      if (!sample) throw new Unreadable("unknown-sound", `WAV ${tag}, ${bits} bits`);
      format = { sample, channels, sampleRate, frame: (channels * bits) / 8 };
    }
    if (name === "data") {
      if (!format?.channels || !format.sampleRate) break;
      const { frame, sampleRate, sample, channels } = format;
      // one that was cut off, or written while it was recorded, goes to the end of the file
      const said = size === 0xffffffff ? large : size;
      const end = said ? Math.min(bytes.size, start + said) : bytes.size;
      const piece = frame * Math.ceil(sampleRate / 4);
      return {
        track: { codec: "pcm", sampleRate, channels, sample },
        seconds: Math.floor((end - start) / frame) / sampleRate,
        async *packets(from) {
          for (let at = from?.at ?? start; at + frame <= end; at += piece) {
            const length = Math.min(piece, Math.floor((end - at) / frame) * frame);
            yield { at, data: await bytes.read(at, length) };
          }
        },
      };
    }
    at = start + size + (size % 2);
  }
  throw new Unreadable("damaged", "a WAV file without samples");
}
