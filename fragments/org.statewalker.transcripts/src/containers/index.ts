// The container of a file, told by its first bytes, not by its name.

import type { RangeFile } from "@statewalker/fragment.ocr/ranges-worker";
import { matroska } from "./matroska.js";
import { mp4 } from "./mp4.js";
import { ogg } from "./ogg.js";
import { adts, afterTags, flac, mp3 } from "./streams.js";
import { ascii, Bytes, type Container, Unreadable } from "./track.js";
import { wav } from "./wav.js";

/** The container of the file; refused when it says what no recording is. */
export async function open(file: RangeFile): Promise<Container> {
  const its = await containerOf(file);
  const { sampleRate, channels } = its.track;
  if (!(sampleRate >= 4_000 && sampleRate <= 400_000 && channels >= 1 && channels <= 32))
    throw new Unreadable("damaged", `${channels} channels at ${sampleRate}`);
  return its;
}

async function containerOf(file: RangeFile): Promise<Container> {
  const bytes = new Bytes(file);
  const head = await bytes.read(0, 16);
  const starts = ascii(head, 0, 4);
  if ((starts === "RIFF" || starts === "RF64") && ascii(head, 8, 4) === "WAVE") return wav(bytes);
  if (starts === "OggS") return ogg(bytes);
  if (starts === "\x1a\x45\xdf\xa3") return matroska(bytes);
  if (["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(ascii(head, 4, 4)))
    return mp4(bytes);
  if (ascii(await bytes.read(await afterTags(bytes), 4)) === "fLaC") return flac(bytes);
  // the one whose frames begin first: after some junk, the other's may seem to
  const [its] = [await adts(bytes), await mp3(bytes)]
    .filter((found) => found !== undefined)
    .sort((a, b) => a.start - b.start);
  if (!its) throw new Unreadable("unknown-sound");
  return its;
}
