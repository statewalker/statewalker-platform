// What the Worker does with one picture.

import { type Modules, readJpeg, readWebp, writeJpeg, writeWebp } from "./codecs.js";
import type { Area, Format, Made, Task } from "./job.js";
import { type Limits, SIDE } from "./limits.js";
import { cleaned, formatOf, type Said, saidOf } from "./parts.js";
import {
  blacken,
  both,
  coarsen,
  cut,
  exifOf,
  laid,
  type Pixels,
  scaled,
  shaped,
  turned,
  within,
} from "./pixels.js";
import { readPng, writePng } from "./png.js";
import { Refused } from "./refused.js";
import { lettered } from "./text.js";

/** How well a picture is written when only a part of it was changed. */
const KEPT = 92;

export interface Tools {
  modules: Modules;
  font: () => Uint8Array;
}

/** Does the task with the picture that is the first file; gives the one it makes. Throws `Refused`. */
export async function work(
  task: Task,
  read: (file: number) => Promise<Uint8Array>,
  limits: Limits,
  give: (made: Made) => Promise<void>,
  tools: Tools,
): Promise<number> {
  const { bytes, format, said } = await known(await read(0), limits);
  /** As it is shown. */
  const size =
    said.turn > 4
      ? { width: said.height, height: said.width }
      : { width: said.width, height: said.height };
  if (task.do === "look") {
    await give({ bytes: new Uint8Array(1), format, ...size });
    return 1;
  }
  if (task.do === "clean") {
    const clean = cleaned(bytes, format, said);
    if (!clean) throw new Refused("bad-picture");
    await give({ bytes: clean, format, ...size });
    return 1;
  }
  if (said.moving) throw new Refused("moving");
  const write = async (pixels: Pixels, to: Format, quality: number) => {
    const side = Math.max(pixels.width, pixels.height);
    if (side > SIDE[to]) throw new Refused("too-large");
    const made =
      to === "png"
        ? await writePng(pixels, said.profile)
        : to === "jpeg"
          ? await writeJpeg(tools.modules, pixels, quality, said.profile)
          : await writeWebp(tools.modules, pixels, quality, said.profile);
    if (!made) throw new Refused("too-large");
    return made;
  };
  const pixels = async () => turned(await pixelsOf(bytes, format, tools.modules), said.turn);

  if (task.do === "convert") {
    const to = task.format ?? format;
    const by = Math.min(
      1,
      (task.width ?? Number.POSITIVE_INFINITY) / size.width,
      (task.height ?? Number.POSITIVE_INFINITY) / size.height,
    );
    const [w, h] = [size.width, size.height].map((n) => Math.max(1, Math.round(n * by))) as [
      number,
      number,
    ];
    const made = await write(scaled(await pixels(), w, h), to, task.quality);
    if (to === format && by === 1 && made.length >= bytes.length * WORTH)
      throw new Refused("no-gain");
    await give({ bytes: made, format: to, width: w, height: h });
    return 1;
  }
  let its: Pixels;
  // without loss where the format can: a PNG, and a WebP that had lost none
  const quality = format === "webp" && lossless(bytes) ? 100 : KEPT;
  if (task.do === "edit") {
    const area = task.area
      ? within(task.area, size)
      : task.shape
        ? shaped(size, task.shape)
        : undefined;
    if (task.area && !area) throw new Refused("no-area", size);
    const turn = exifOf(task.turn ?? 0, task.mirror ?? false);
    if (!area && format === "jpeg") {
      // only said, as a camera does: its pixels stay as they are
      const made = cleaned(bytes, format, { ...said, turn: both(said.turn, turn) });
      if (!made) throw new Refused("bad-picture");
      const across = turn > 4;
      await give({
        bytes: made,
        format,
        width: across ? size.height : size.width,
        height: across ? size.width : size.height,
      });
      return 1;
    }
    const whole = await pixels();
    its = turned(area ? cut(whole, area) : whole, turn);
  } else if (task.do === "hide") {
    const areas = task.areas.map((area) => within(area, size));
    if (areas.some((area) => !area)) throw new Refused("no-area", size);
    its = await pixels();
    for (const area of areas as Area[])
      task.cover === "black" ? blacken(its, area) : coarsen(its, area);
  } else {
    its = await pixels();
    mark(its, await markOf(task, its, read, limits, tools), task);
  }
  await give({
    bytes: await write(its, format, quality),
    format,
    width: its.width,
    height: its.height,
  });
  return 1;
}
/** A result is given when it is at least this much smaller. */
const WORTH = 0.97;

const lossless = (bytes: Uint8Array) => {
  // the first of its parts that is one of pixels
  const text = String.fromCharCode(...bytes.subarray(12, 4096));
  return /VP8[ L]/.exec(text)?.[0] === "VP8L";
};

/** What a file is, when it is a picture that can be worked on. */
async function known(
  bytes: Uint8Array,
  limits: Limits,
): Promise<{ bytes: Uint8Array; format: Format; said: Said }> {
  const format = formatOf(bytes);
  const said = format && (await saidOf(bytes, format));
  if (!format || !said || (!said.moving && !(said.width && said.height)))
    throw new Refused("bad-picture");
  if (said.width * said.height > limits.pixels) throw new Refused("too-large");
  return { bytes, format, said };
}
async function pixelsOf(bytes: Uint8Array, format: Format, modules: Modules): Promise<Pixels> {
  if (format === "jpeg" && (await saidOf(bytes, format))?.colours === 4)
    throw new Refused("print-colours");
  const its =
    format === "png"
      ? readPng(bytes)
      : format === "jpeg"
        ? await readJpeg(modules, bytes)
        : await readWebp(modules, bytes);
  if (!its) throw new Refused("bad-picture");
  return its;
}

// ---- marks ----

type Mark = Extract<Task, { do: "mark" }>;
/** The mark as wide as it is to be; `its`: the picture it goes on. */
async function markOf(
  { text, size }: Mark,
  its: Pixels,
  read: (file: number) => Promise<Uint8Array>,
  limits: Limits,
  { modules, font }: Tools,
): Promise<Pixels> {
  // of a picture that stands, as of one that lies
  const wide = Math.max(8, Math.round(size * Math.min(its.width, its.height * 1.5)));
  if (text !== undefined) {
    const made = lettered(text, font(), wide);
    if (!made) throw new Refused("no-letters");
    return made;
  }
  try {
    const logo = await known(await read(1), limits);
    if (logo.said.moving) throw new Refused("moving");
    const whole = turned(await pixelsOf(logo.bytes, logo.format, modules), logo.said.turn);
    return scaled(whole, wide, Math.max(1, Math.round((whole.height * wide) / whole.width)));
  } catch (e) {
    if (e instanceof Refused) e.file = 1;
    throw e;
  }
}
function mark(its: Pixels, over: Pixels, { place, strength }: Mark) {
  const room = Math.round(Math.min(its.width, its.height) * 0.03);
  const [x, y] = [its.width - over.width, its.height - over.height];
  if (place === "all") {
    const [across, down] = [
      Math.round(over.width * 1.6),
      Math.round(over.height * 1.6 + over.width * 0.5),
    ];
    for (let row = 0, top = room; top < its.height; row++, top += down)
      for (let left = room - (row % 2) * (across >> 1); left < its.width; left += across)
        laid(its, over, left, top, strength);
    return;
  }
  const left = place === "middle" ? x >> 1 : place.endsWith("left") ? room : x - room;
  const top = place === "middle" ? y >> 1 : place.startsWith("top") ? room : y - room;
  laid(its, over, left, top, strength);
}
