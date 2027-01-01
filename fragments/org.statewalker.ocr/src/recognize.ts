// The text of a picture, by Tesseract (tesseract-wasm). It runs in a Worker of its own (worker.ts):
// a page takes seconds of a processor.

import { createOCREngine, layoutFlags, type OCREngine } from "tesseract-wasm";
import { LIMITS } from "./limits.js";
import { sureness, type Word } from "./paragraphs.js";
import { type Gray, rowsOf, turned } from "./pixels.js";

/** A page is read in bands of about so many pixels, as the memory Tesseract takes for one is never
 * given back; the rows above and below a band read with it, so that a line at its edge is whole. */
const BAND = { pixels: 3_000_000, overlap: 120 };

/** What `create` hands Tesseract's glue in place of the bytes of its WebAssembly. */
const STAND_IN = new Uint8Array([0]);

/** An engine for each model, of the compiled Tesseract: the glue compiles it from bytes, which
 * Workers refuse, so its one call is answered here. */
export async function engineOf(tesseract: WebAssembly.Module, model: Uint8Array) {
  const original = WebAssembly.instantiate;
  WebAssembly.instantiate = (async (source: unknown, imports?: WebAssembly.Imports) =>
    source === STAND_IN || (source as Uint8Array)?.length === 1
      ? { module: tesseract, instance: await original(tesseract, imports) }
      : original(source as WebAssembly.Module, imports)) as typeof WebAssembly.instantiate;
  try {
    const engine = await createOCREngine({ wasmBinary: STAND_IN });
    engine.loadModel(model);
    return engine;
  } finally {
    WebAssembly.instantiate = original;
  }
}

function wordsIn(engine: OCREngine, picture: Gray): Word[] {
  const { width, height } = picture;
  const band = Math.max(4 * BAND.overlap, Math.floor(BAND.pixels / width));
  const words: Word[] = [];
  for (let from = 0; from < height; from += band) {
    const to = Math.min(height, from + band);
    const top = Math.max(0, from - BAND.overlap);
    engine.loadImage(rowsOf(picture, top, Math.min(height, to + BAND.overlap)) as ImageData);
    try {
      for (const { text, confidence, rect, flags } of engine.getTextBoxes("word")) {
        // a word is of the band that holds its middle
        const middle = top + (rect.top + rect.bottom) / 2;
        if (!text.trim() || middle < from || middle >= to) continue;
        words.push({
          text: text.trim(),
          confidence,
          left: rect.left,
          top: top + rect.top,
          right: rect.right,
          bottom: top + rect.bottom,
          starts: (flags & layoutFlags.StartOfLine) !== 0,
          ends: (flags & layoutFlags.EndOfLine) !== 0,
        });
      }
    } finally {
      engine.clearImage();
    }
  }
  return words;
}

/** By how much a page lies on its side, or on its head, as its middle tells. */
function lies(engine: OCREngine, picture: Gray): number {
  const rows = Math.min(picture.height, Math.ceil(BAND.pixels / picture.width));
  const top = (picture.height - rows) >> 1;
  engine.loadImage(rowsOf(picture, top, top + rows) as ImageData);
  try {
    const { rotation, confidence } = engine.getOrientation();
    return confidence > 0.5 ? rotation : 0;
  } finally {
    engine.clearImage();
  }
}

/** The words of a picture, however it is turned: `turn` says by how much, clockwise, it was turned
 * to be read, and `width` and `height` are its size then. */
export interface Words {
  words: Word[];
  turn: number;
  width: number;
  height: number;
}
export function read(engine: OCREngine, picture: Gray): Words {
  const { width, height } = picture;
  const none = { words: [], turn: 0, width, height };
  if (width < LIMITS.smallest || height < LIMITS.smallest) return none;
  const rotation = lies(engine, picture);
  const asItIs = () => ({ ...none, words: wordsIn(engine, picture) });
  if (!rotation) return asItIs();
  const turn = 360 - rotation;
  const its = turned(picture, turn);
  const upright = { words: wordsIn(engine, its), turn, width: its.width, height: its.height };
  // the guess goes by the shape of Latin letters: not to be trusted when little comes of it
  if (sureness(upright.words) > 0.8) return upright;
  const other = asItIs();
  return sureness(other.words) > sureness(upright.words) ? other : upright;
}
