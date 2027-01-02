// MP4, M4A and MOV: the index says where each packet of sound is, so of a video only the sound is
// read. Those written while they were recorded have no index, but one before each fragment.

import {
  ascii,
  type Bytes,
  type Codec,
  type Container,
  MOST,
  type Packet,
  type Sample,
  SIZES,
  type Track,
  Unreadable,
  viewOf,
} from "./track.js";

/** The largest index read: that of a video of a day. */
const INDEX = MOST;
/** Packets that stand so close are read at once, and so much of them at most. */
const GAP = 16 * 1024;
const RUN = 512 * 1024;
/** So many such runs are read ahead. */
const AHEAD = 6;

interface Box {
  name: string;
  start: number;
  end: number;
}
/** The boxes in a part of memory. */
function* boxes(data: Uint8Array, from = 0, to = data.length): Generator<Box> {
  const view = viewOf(data);
  for (let at = from; at + 8 <= to; ) {
    let size = view.getUint32(at);
    let head = 8;
    if (size === 1 && at + 16 <= to) {
      size = Number(view.getBigUint64(at + 8));
      head = 16;
    }
    if (size === 0) size = to - at;
    if (size < head) return;
    yield { name: ascii(data, at + 4, 4), start: at + head, end: Math.min(to, at + size) };
    at += size;
  }
}
function inside(data: Uint8Array, path: string, from = 0, to = data.length): Box | undefined {
  let at: Box = { name: "", start: from, end: to };
  for (const name of path.split("/")) {
    const its = first(boxes(data, at.start, at.end), (b) => b.name === name);
    if (!its) return undefined;
    at = its;
  }
  return at;
}
/** A box may hold millions of others: they are not listed first. */
function first(all: Iterable<Box>, is: (box: Box) => boolean): Box | undefined {
  for (const its of all) if (is(its)) return its;
  return undefined;
}
const lying = () => new Unreadable("damaged", "MP4 with more sound than its file holds");

/** The decoder's setup in an `esds` box: descriptors, each in the one before. */
function esds(data: Uint8Array, from: number, to: number) {
  let at = from + 4;
  let kind = 0;
  while (at + 2 <= to) {
    const tag = data[at++];
    let size = 0;
    for (let n = 0; n < 4; n++) {
      const b = data[at++] ?? 0;
      size = (size << 7) | (b & 127);
      if (!(b & 128)) break;
    }
    if (tag === 3) {
      const flags = data[at + 2] ?? 0;
      at +=
        3 +
        (flags & 128 ? 2 : 0) +
        (flags & 64 ? 1 + (data[at + 3] ?? 0) : 0) +
        (flags & 32 ? 2 : 0);
    } else if (tag === 4) {
      kind = data[at] ?? 0;
      at += 13;
    } else if (tag === 5) return { kind, setup: data.slice(at, Math.min(to, at + size)) };
    else at += size;
  }
  return { kind, setup: undefined };
}

const PCM: Record<string, Sample> = {
  sowt: "s16",
  twos: "s16be",
  in24: "s24be",
  alaw: "alaw",
  ulaw: "mulaw",
};

function trackOf(data: Uint8Array, { name, start, end }: Box): Track {
  const view = viewOf(data);
  let channels = view.getUint16(start + 16);
  let sampleRate = view.getUint32(start + 24) >>> 16;
  // QuickTime's own, which are longer
  const version = view.getUint16(start + 8);
  let from = start + 28;
  if (version === 1) from += 16;
  if (version === 2) {
    sampleRate = view.getFloat64(start + 32);
    channels = view.getUint32(start + 40);
    from += 36;
  }
  const its = (codec: Codec, more: Partial<Track> = {}): Track => ({
    codec,
    sampleRate,
    channels,
    ...more,
  });
  const box = (path: string) => inside(data, path, from, end);
  if (PCM[name]) return its("pcm", { sample: PCM[name] as Sample });
  if (name === ".mp3") return its("mp3");
  if (name === "mp4a") {
    const at = box("esds") ?? box("wave/esds");
    const { kind, setup } = at ? esds(data, at.start, at.end) : { kind: 0, setup: undefined };
    if (kind === 0x69 || kind === 0x6b) return its("mp3");
    if (setup?.length) return its("aac", { description: setup });
  }
  if (name === "Opus") {
    const at = box("dOps");
    if (at) {
      // as Ogg has it: the same fields, in the other order of bytes
      const head = new Uint8Array(19);
      head.set(new TextEncoder().encode("OpusHead"));
      head[8] = 1;
      head[9] = data[at.start + 1] ?? 2;
      const to = viewOf(head);
      to.setUint16(10, view.getUint16(at.start + 2), true);
      to.setUint32(12, view.getUint32(at.start + 4), true);
      return its("opus", { sampleRate: 48000, description: head });
    }
  }
  if (name === "fLaC") {
    const at = box("dfLa");
    if (at) return its("flac", { description: data.slice(at.start + 8, at.start + 42) });
  }
  throw new Unreadable("unknown-sound", `MP4 with ${name.replace(/[^\w.-]/g, "")}`);
}

/** Packets of sound, one after the other in the file: where, how long each, and the first one's time. */
interface Run {
  at: number;
  time: number;
  /** Size and duration of each. */
  sizes: [number, number][];
}

/** The runs of a track's index, each of some hundred packets at most. What it says is not believed: a
 * few bytes can name thousands of millions of packets. `most`: the file's size. */
function* indexed(
  data: Uint8Array,
  stbl: Box,
  scale: number,
  frame: number,
  most: number,
): Generator<Run> {
  const view = viewOf(data);
  const at = (name: string) => inside(data, name, stbl.start, stbl.end);
  const [stts, stsc, stsz, stco, co64] = ["stts", "stsc", "stsz", "stco", "co64"].map(at);
  const offsets = stco ?? co64;
  if (!stts || !stsc || !stsz || !offsets) return;
  const fits = (box: Box, head: number, each: number, said: number) =>
    Math.min(said, Math.floor((box.end - box.start - head) / each));
  const fixed = view.getUint32(stsz.start + 4);
  const count = fixed
    ? view.getUint32(stsz.start + 8)
    : fits(stsz, 12, 4, view.getUint32(stsz.start + 8));
  if (fixed * count > most) throw lying();
  const chunks = fits(offsets, 8, co64 === offsets ? 8 : 4, view.getUint32(offsets.start + 4));
  const firsts = fits(stsc, 8, 12, view.getUint32(stsc.start + 4));
  const times = fits(stts, 8, 8, view.getUint32(stts.start + 4));
  let [n, entry, time, rule] = [0, 0, 0, 0];
  let left = times ? view.getUint32(stts.start + 8) : 0;
  const took = () => {
    while (!left && entry < times - 1) left = view.getUint32(stts.start + 8 + 8 * ++entry);
    left--;
    return view.getUint32(stts.start + 12 + 8 * entry) / scale;
  };
  for (let chunk = 0; chunk < chunks && n < count; chunk++) {
    while (rule < firsts - 1 && view.getUint32(stsc.start + 8 + 12 * (rule + 1)) <= chunk + 1)
      rule++;
    const samples = view.getUint32(stsc.start + 12 + 12 * rule);
    let from =
      co64 === offsets
        ? Number(view.getBigUint64(offsets.start + 8 + 8 * chunk))
        : view.getUint32(offsets.start + 8 + 4 * chunk);
    if (frame) {
      // samples as they are, each a packet by the index: a chunk of them is one here
      const its = Math.min(samples, count - n);
      const long = its / scale;
      if (its) yield { at: from, time, sizes: [[its * frame, long]] };
      n += its;
      time += long;
      continue;
    }
    let run: Run = { at: from, time, sizes: [] };
    for (let i = 0; i < samples && n < count; i++, n++) {
      const size = fixed || view.getUint32(stsz.start + 12 + 4 * n);
      const long = took();
      if (!size) {
        // no packet, though its time passes
        if (run.sizes.length) yield run;
        time += long;
        run = { at: from, time, sizes: [] };
        continue;
      }
      run.sizes.push([size, long]);
      from += size;
      time += long;
      if (run.sizes.length === 256) {
        yield run;
        run = { at: from, time, sizes: [] };
      }
    }
    if (run.sizes.length) yield run;
  }
}

interface Defaults {
  duration: number;
  size: number;
}
/** The runs of one fragment, `moof`, which stands at `base`. */
function* fragment(
  data: Uint8Array,
  base: number,
  id: number,
  scale: number,
  usual: Defaults,
  clock: { time: number },
  most: number,
): Generator<Run> {
  const view = viewOf(data);
  for (const traf of boxes(data)) {
    if (traf.name !== "traf") continue;
    const tfhd = inside(data, "tfhd", traf.start, traf.end);
    if (!tfhd || view.getUint32(tfhd.start + 4) !== id) continue;
    const flags = view.getUint32(tfhd.start) & 0xffffff;
    let at = tfhd.start + 8;
    let from = base;
    if (flags & 1) {
      from = Number(view.getBigUint64(at));
      at += 8;
    }
    if (flags & 2) at += 4;
    let { duration, size } = usual;
    if (flags & 8) {
      duration = view.getUint32(at);
      at += 4;
    }
    if (flags & 16) size = view.getUint32(at);
    const tfdt = inside(data, "tfdt", traf.start, traf.end);
    if (tfdt)
      clock.time =
        (data[tfdt.start]
          ? Number(view.getBigUint64(tfdt.start + 4))
          : view.getUint32(tfdt.start + 4)) / scale;
    for (const trun of boxes(data, traf.start, traf.end)) {
      if (trun.name !== "trun") continue;
      const has = view.getUint32(trun.start) & 0xffffff;
      const count = view.getUint32(trun.start + 4);
      let p = trun.start + 8;
      if (has & 1) {
        from = base + view.getInt32(p);
        p += 4;
      }
      if (has & 4) p += 4;
      const each = [0x100, 0x200, 0x400, 0x800].filter((flag) => has & flag).length * 4;
      if (count * each > trun.end - p || (!(has & 0x200) && count * size > most)) throw lying();
      let run: Run = { at: from, time: clock.time, sizes: [] };
      if (!size && !(has & 0x200)) {
        // no packets, though their time passes
        if (!(has & 0x100)) clock.time += (count * duration) / scale;
        continue;
      }
      for (let i = 0; i < count; i++) {
        let [long, its] = [duration, size];
        if (has & 0x100) {
          long = view.getUint32(p);
          p += 4;
        }
        if (has & 0x200) {
          its = view.getUint32(p);
          p += 4;
        }
        if (has & 0x400) p += 4;
        if (has & 0x800) p += 4;
        if (!its) {
          // no packet, though its time passes
          if (run.sizes.length) yield run;
          clock.time += long / scale;
          run = { at: from, time: clock.time, sizes: [] };
          continue;
        }
        run.sizes.push([its, long / scale]);
        from += its;
        clock.time += long / scale;
        if (run.sizes.length === 1024) {
          yield run;
          run = { at: from, time: clock.time, sizes: [] };
        }
      }
      if (run.sizes.length) yield run;
    }
  }
}

/** The packets of runs, read a few runs ahead. */
async function* read(
  bytes: Bytes,
  runs: AsyncIterable<Run> | Iterable<Run>,
  skip: number,
): AsyncGenerator<Packet> {
  interface Part {
    from: number;
    to: number;
    runs: Run[];
  }
  const packets = async ({ from, to, runs }: Part): Promise<Packet[]> => {
    const data = to - from > 0 ? await bytes.file.get(from, Math.min(to, bytes.size)) : undefined;
    return runs.flatMap((run) => {
      let { at, time } = run;
      return run.sizes.flatMap(([size, long]): Packet[] => {
        const its = {
          at,
          time,
          data: data?.slice(at - from, at - from + size) ?? new Uint8Array(),
        };
        at += size;
        time += long;
        return its.data.length === size && size ? [its] : [];
      });
    });
  };
  const ahead: Promise<Packet[]>[] = [];
  let part: Part | undefined;
  const ask = () => {
    if (!part) return;
    const its = packets(part);
    its.catch(() => undefined);
    ahead.push(its);
    part = undefined;
  };
  let all = 0;
  let n = 0;
  for await (const run of runs) {
    // the file is read without waiting where it is in memory: who ends this Worker has its turn
    if (++n % 200 === 0) await new Promise((next) => setTimeout(next, 0));
    const end = run.at + run.sizes.reduce((sum, [size]) => sum + size, 0);
    const long = run.sizes.reduce((sum, [, its]) => sum + its, 0);
    // the same bytes may be named by two, and not by many
    all += end - run.at;
    if (all > 2 * bytes.size) throw lying();
    // those before the time it starts from
    if (skip && run.time + long <= skip) continue;
    if (end - run.at > 32 * RUN) throw new Unreadable("damaged", "MP4 with packets too large");
    if (part && run.at >= part.to && run.at - part.to < GAP && end - part.from < RUN) {
      part.to = end;
      part.runs.push(run);
    } else {
      ask();
      part = { from: run.at, to: end, runs: [run] };
    }
    while (ahead.length >= AHEAD) yield* (await ahead.shift()) ?? [];
  }
  ask();
  for (const its of ahead) yield* await its;
}

export async function mp4(bytes: Bytes): Promise<Container> {
  let moov: Uint8Array | undefined;
  let after = 0;
  for (let at = 0; at + 8 <= bytes.size; ) {
    const head = await bytes.read(at, 16);
    const view = viewOf(head);
    let size = view.getUint32(0);
    if (size === 1 && head.length === 16) size = Number(view.getBigUint64(8));
    if (size === 0) size = bytes.size - at;
    if (size < 8) break;
    const name = ascii(head, 4, 4);
    if (name === "moov") {
      if (size > INDEX) throw new Unreadable("damaged", "MP4 with too large an index");
      const from = at + (view.getUint32(0) === 1 ? 16 : 8);
      moov = (await bytes.read(from, at + size - from)).slice();
      after = at + size;
      break;
    }
    at += size;
  }
  if (!moov) throw new Unreadable("damaged", "MP4 without an index");
  const data = moov;
  const view = viewOf(data);
  for (const trak of boxes(data)) {
    if (trak.name !== "trak") continue;
    const at = (path: string) => inside(data, path, trak.start, trak.end);
    const hdlr = at("mdia/hdlr");
    if (!hdlr || ascii(data, hdlr.start + 8, 4) !== "soun") continue;
    const [mdhd, tkhd, stbl] = [at("mdia/mdhd"), at("tkhd"), at("mdia/minf/stbl")];
    const stsd = at("mdia/minf/stbl/stsd");
    const entry = stsd && first(boxes(data, stsd.start + 8, stsd.end), () => true);
    if (!mdhd || !tkhd || !stbl || !entry) continue;
    const scale = view.getUint32(mdhd.start + (data[mdhd.start] ? 20 : 12));
    const id = view.getUint32(tkhd.start + (data[tkhd.start] ? 20 : 12));
    if (!scale) throw new Unreadable("damaged", "MP4 without a clock");
    const track = trackOf(data, entry);
    const long = data[mdhd.start]
      ? Number(view.getBigUint64(mdhd.start + 24))
      : view.getUint32(mdhd.start + 16);
    const frame = track.sample ? SIZES[track.sample] * track.channels : 0;
    const mvex = inside(data, "mvex");
    const trex =
      mvex &&
      first(
        boxes(data, mvex.start, mvex.end),
        (b) => b.name === "trex" && view.getUint32(b.start + 4) === id,
      );
    async function* runs() {
      yield* indexed(data, stbl as Box, scale, frame, bytes.size);
      if (!mvex) return;
      const usual = trex
        ? { duration: view.getUint32(trex.start + 12), size: view.getUint32(trex.start + 16) }
        : { duration: 0, size: 0 };
      const clock = { time: 0 };
      for (let at = after; at + 8 <= bytes.size; ) {
        const head = await bytes.read(at, 16);
        let size = viewOf(head).getUint32(0);
        if (size === 1 && head.length === 16) size = Number(viewOf(head).getBigUint64(8));
        if (size < 8) return;
        if (ascii(head, 4, 4) === "moof" && size < INDEX)
          yield* fragment(
            (await bytes.read(at + 8, size - 8)).slice(),
            at,
            id,
            scale,
            usual,
            clock,
            bytes.size,
          );
        at += size;
      }
    }
    return {
      track,
      ...(long && long !== 0xffffffff ? { seconds: long / scale } : {}),
      // it starts again by the time: the index leads there
      packets: (from) => read(bytes, runs(), from?.time ?? 0),
    };
  }
  throw new Unreadable("no-sound");
}
