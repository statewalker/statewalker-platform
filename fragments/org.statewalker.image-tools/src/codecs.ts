// MozJPEG and libwebp (WebAssembly), each started when it is first needed.

import jpegDecoding from "@jsquash/jpeg/codec/dec/mozjpeg_dec.js";
import jpegEncoding from "@jsquash/jpeg/codec/enc/mozjpeg_enc.js";
import webpDecoding from "@jsquash/webp/codec/dec/webp_dec.js";
import webpEncoding from "@jsquash/webp/codec/enc/webp_enc.js";
import { jpegWith, webpWith } from "./parts.js";
import { isClear, onWhite, type Pixels } from "./pixels.js";
import { isGray, isGrayProfile } from "./png.js";

/** The compiled codecs, as the host gives them: a Worker compiles none from bytes. */
export interface Modules {
  jpegDecoder: WebAssembly.Module;
  jpegEncoder: WebAssembly.Module;
  webpDecoder: WebAssembly.Module;
  webpEncoder: WebAssembly.Module;
}

type Made = (instance: WebAssembly.Instance, module: WebAssembly.Module) => void;
/** Has Emscripten's glue take a module that is compiled already. */
const given = (module: WebAssembly.Module) =>
  ({
    locateFile: (file: string) => file,
    instantiateWasm(imports: WebAssembly.Imports, made: Made) {
      void WebAssembly.instantiate(module, imports).then((its) => made(its, module));
      return {};
    },
  }) as never;

/** A codec ends as a program does, with an exit that is no error. */
function tried<T>(work: () => T): T | undefined {
  try {
    return work();
  } catch {
    return undefined;
  }
}

type Decoded = { width: number; height: number; data: Uint8ClampedArray } | null | undefined;
const pixelsOf = (its: Decoded): Pixels | undefined =>
  its
    ? {
        width: its.width,
        height: its.height,
        data: new Uint8Array(its.data.buffer, its.data.byteOffset, its.data.byteLength),
      }
    : undefined;

/** As it is stored: its turn is the reader's to follow. Undefined when it is damaged. */
export async function readJpeg(modules: Modules, bytes: Uint8Array): Promise<Pixels | undefined> {
  const codec = await jpegDecoding(given(modules.jpegDecoder));
  return pixelsOf(tried(() => codec.decode(bytes as BufferSource, false)) as Decoded);
}
export async function readWebp(modules: Modules, bytes: Uint8Array): Promise<Pixels | undefined> {
  const codec = await webpDecoding(given(modules.webpDecoder));
  return pixelsOf(tried(() => codec.decode(bytes as BufferSource)) as Decoded);
}

const GRAY = 1;
const COLOUR = 3;
/** See-through parts become white. */
export async function writeJpeg(
  modules: Modules,
  its: Pixels,
  quality: number,
  profile?: Uint8Array,
): Promise<Uint8Array | undefined> {
  const pixels = isClear(its) ? onWhite(its) : its;
  const gray = isGray(pixels) && (!profile || isGrayProfile(profile));
  const codec = await jpegEncoding(given(modules.jpegEncoder));
  const made = tried(() =>
    codec.encode(pixels.data as BufferSource, pixels.width, pixels.height, {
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
      quality,
      chroma_quality: quality,
      color_space: gray ? GRAY : COLOUR,
    }),
  );
  // what it gives lies in its own memory
  const bytes = made && new Uint8Array(made);
  return bytes && profile && gray === isGrayProfile(profile) ? jpegWith(bytes, profile) : bytes;
}

/** With a quality of 100 no pixel is changed. */
export async function writeWebp(
  modules: Modules,
  { width, height, data }: Pixels,
  quality: number,
  profile?: Uint8Array,
): Promise<Uint8Array | undefined> {
  const codec = await webpEncoding(given(modules.webpEncoder));
  const made = tried(() =>
    codec.encode(data as BufferSource, width, height, {
      quality: quality === 100 ? 75 : quality,
      target_size: 0,
      target_PSNR: 0,
      method: 4,
      sns_strength: 50,
      filter_strength: 60,
      filter_sharpness: 0,
      filter_type: 1,
      partitions: 0,
      segments: 4,
      pass: 1,
      show_compressed: 0,
      preprocessing: 0,
      autofilter: 0,
      partition_limit: 0,
      alpha_compression: 1,
      alpha_filtering: 1,
      alpha_quality: 100,
      lossless: quality === 100 ? 1 : 0,
      exact: 0,
      image_hint: 0,
      emulate_jpeg_size: 0,
      thread_level: 0,
      low_memory: 0,
      near_lossless: 100,
      use_delta_palette: 0,
      use_sharp_yuv: 0,
      qmin: 0,
      qmax: 100,
    }),
  );
  const bytes = made ? new Uint8Array(made) : undefined;
  // its pixels have three colours, which a profile for gray does not fit
  return bytes && profile && !isGrayProfile(profile) ? webpWith(bytes, profile) : bytes;
}
