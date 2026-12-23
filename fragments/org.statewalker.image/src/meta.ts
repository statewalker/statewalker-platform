// What an image's header says of it: its format and its size in pixels. The scenario's stand-in
// image is text, "PNG <w>x<h>".

import { declare, type Resource } from "@statewalker/core.sdk";
import { FileContent } from "@statewalker/system.files/api";
import { ID, type ImageMeta } from "./api.js";
import { sizeOf } from "./size.js";

const { key } = declare(ID);

/** The bitmaps this fragment reads (SIGNATURES); an SVG is text, opened by the text editor. */
export const IMAGES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

const SIGNATURES: [string, number[]][] = [
  ["PNG", [0x89, 0x50, 0x4e, 0x47]],
  ["JPEG", [0xff, 0xd8, 0xff]],
  ["GIF", [0x47, 0x49, 0x46, 0x38]],
  ["WEBP", [0x52, 0x49, 0x46, 0x46]],
];

/** The format the bytes are really in; undefined when they are no image a browser draws. */
export const formatOf = (b: Uint8Array) =>
  SIGNATURES.find(([, sig]) => sig.every((x, i) => b[i] === x))?.[0];

/** How much of a file is read for its header (bytes): a JPEG's size may come after a colour profile
 * and a thumbnail. */
const HEADER = 1024 * 1024;

/** The first `most` bytes of a file: whatever its size, no more is held. */
export async function headerOf(resource: Resource, most = HEADER): Promise<Uint8Array> {
  const { files, path } = resource.require(FileContent);
  const chunks: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of files.read(path, { length: most })) {
    chunks.push(chunk);
    length += chunk.length;
    if (length >= most) break;
  }
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out.subarray(0, most);
}

/** The image's format and size (0 × 0 when its header does not hold one). */
export const meta = (resource: Resource) =>
  resource.memo(key("meta"), async (): Promise<ImageMeta> => {
    const bytes = await headerOf(resource);
    const format = formatOf(bytes);
    if (format) return { format, ...(sizeOf(format, bytes) ?? { width: 0, height: 0 }) };
    const content = new TextDecoder().decode(bytes);
    const [, f = "", w = "0", h = "0"] = content.match(/^(\w+) (\d+)x(\d+)/) ?? [];
    return { format: f, width: Number(w), height: Number(h) };
  });
