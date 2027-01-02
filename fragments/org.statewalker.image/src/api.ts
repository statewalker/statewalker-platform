// The image fragment's public contract: types and tokens only.

import { declare, type Rendition, viewToken } from "@statewalker/core.sdk";

export const ID = "org.statewalker.image";
const { adapter } = declare(ID);

/** The viewer's component, drawn by the client half (client/client.tsx): the image named by the
 * view's `uri`, its bytes read through the runtime's content route. */
export const IMAGE_VIEWER = "ImageViewer";

export interface ImageMeta {
  format: string;
  width: number;
  height: number;
}

/** resource+meta://… : the image's metadata as JSON. */
export const MetaView = viewToken<Rendition & { body: ImageMeta }>("meta");
/** resource+thumb://…?w=128 : a smaller image. */
export const ThumbView = viewToken<Rendition>("thumb");

/** What other fragments do with parts of a picture that a person marked in the viewer, which has a
 * button for each: entries beside one another (`provide(ImageTools, …)`). */
export interface ImageToolsApi {
  /** Those for a picture of this kind. */
  tools(mime: string): Promise<ImageTool[]>;
}
export interface ImageTool {
  /** The text of its button. */
  label: string;
  /** The id of the command that does it: given the picture as `file` and the boxes as `areas`, in its
   * pixels from the upper left corner, as it is shown. It is run as the person who drew them, with
   * `choose`, so that it asks what else it has to know. */
  command: string;
  /** It takes a single box. */
  one?: boolean;
}
export const ImageTools = adapter<ImageToolsApi>("image-tools");
