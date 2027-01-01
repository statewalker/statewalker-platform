// JPEG pictures: what one says of itself, and MozJPEG (WebAssembly) to read and write them.

import decoding from "@jsquash/jpeg/codec/dec/mozjpeg_dec.js";
import encoding, { type EncodeOptions } from "@jsquash/jpeg/codec/enc/mozjpeg_enc.js";

/** The compiled codec, as the host gives it: a Worker compiles none from bytes. */
export interface Codec {
  decoder: WebAssembly.Module;
  encoder: WebAssembly.Module;
}
/** A picture's pixels: red, green, blue and one unused byte each. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array;
}
/** Each answers nothing for what the codec can't work on. */
export interface Jpeg {
  /** As it is stored: its EXIF turn is the reader's to follow. */
  decode(bytes: Uint8Array): Pixels | undefined;
  encode(pixels: Pixels, quality: number, gray?: boolean): Uint8Array | undefined;
}

type Made = (instance: WebAssembly.Instance, module: WebAssembly.Module) => void;
/** Has Emscripten's glue take a module that is compiled already. */
const given = (module: WebAssembly.Module) => ({
  locateFile: (file: string) => file,
  instantiateWasm(imports: WebAssembly.Imports, made: Made) {
    void WebAssembly.instantiate(module, imports).then((its) => made(its, module));
    return {};
  },
});

const OPTIONS: Omit<EncodeOptions, "quality" | "chroma_quality" | "color_space"> = {
  baseline: false,
  arithmetic: false,
  progressive: true,
  optimize_coding: true,
  smoothing: 0,
  quant_table: 3,
  trellis_multipass: false,
  trellis_opt_zero: false,
  trellis_opt_table: false,
  trellis_loops: 1,
  auto_subsample: true,
  chroma_subsample: 2,
  separate_chroma_quality: false,
};
const GRAY = 1;
const COLOUR = 3;

/** The codec ends as a program does, with an exit that is no error, and can go on after it. */
function tried<T>(work: () => T): T | undefined {
  try {
    return work();
  } catch {
    return undefined;
  }
}

export async function jpegOf(codec: Codec): Promise<Jpeg> {
  const [decoder, encoder] = await Promise.all([
    decoding(given(codec.decoder) as never),
    encoding(given(codec.encoder) as never),
  ]);
  return {
    decode(bytes) {
      const its = tried(() => decoder.decode(bytes as BufferSource, false));
      if (!its) return undefined;
      const { buffer, byteOffset, byteLength } = its.data;
      return {
        width: its.width,
        height: its.height,
        data: new Uint8Array(buffer, byteOffset, byteLength),
      };
    },
    encode({ data, width, height }, quality, gray = false) {
      const made = tried(() =>
        encoder.encode(data as BufferSource, width, height, {
          ...OPTIONS,
          quality,
          chroma_quality: quality,
          color_space: gray ? GRAY : COLOUR,
        }),
      );
      // what it gives lies in its own memory
      return made && new Uint8Array(made);
    },
  };
}

/** What a JPEG file says: its size, its colours, and how it is to be turned (EXIF, 1 to 8);
 * undefined when it is none. */
export function jpegInfo(
  bytes: Uint8Array,
): { width: number; height: number; colours: number; turn: number } | undefined {
  const at = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 4 || at.getUint16(0) !== 0xffd8) return undefined;
  let turn = 1;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return undefined;
    const marker = bytes[i + 1] as number;
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2;
      continue;
    }
    const length = at.getUint16(i + 2);
    // the frames; c4, c8 and cc are tables
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return {
        height: at.getUint16(i + 5),
        width: at.getUint16(i + 7),
        colours: bytes[i + 9] as number,
        turn,
      };
    if (marker === 0xda || length < 2) return undefined;
    if (marker === 0xe1) turn = turnIn(bytes.subarray(i + 4, i + 2 + length)) ?? turn;
    i += 2 + length;
  }
  return undefined;
}

/** How an EXIF block says the picture is to be turned. */
function turnIn(block: Uint8Array): number | undefined {
  if (block.length < 14 || String.fromCharCode(...block.subarray(0, 4)) !== "Exif")
    return undefined;
  const at = new DataView(block.buffer, block.byteOffset + 6, block.length - 6);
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
