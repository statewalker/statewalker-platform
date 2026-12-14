// The image fragment's public contract: types and tokens only.

import { type Rendition, viewToken } from "@statewalker/core.kernel";

export const ID = "org.statewalker.image";

export interface ImageMeta {
  format: string;
  width: number;
  height: number;
}

/** resource+meta://… : the image's metadata as JSON. */
export const MetaView = viewToken<Rendition & { body: ImageMeta }>("meta");
/** resource+thumb://…?w=128 : a smaller image. */
export const ThumbView = viewToken<Rendition>("thumb");
