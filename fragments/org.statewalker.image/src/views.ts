// Three views of one image (statewalker-root#705: "a PNG as a smaller image, or as metadata
// JSON"), plus its "editor", a view object that shows the image. A real image (PNG, JPEG, GIF,
// WebP) is named by its `uri`, never its bytes (statewalker-root#907, ADR
// surface-data-and-editor-races decision 2): the client half reads it through the content route.
// Its size is read from a PNG's header; the scenario's stand-in image is text "PNG <w>x<h>", so
// the thumbnail needs no codec.
// Source of the viewer: statewalker-platform apps/files fragments/image-viewer (an <img> over the
// file's blob URL). Dropped: zoom and pan.

import type { Resource } from "@statewalker/core.kernel";
import {
  adapterToken,
  provide,
  type Rendition,
  type View,
  viewType,
} from "@statewalker/core.kernel";
import type { Component } from "@statewalker/core.kernel/a2ui";
import {
  bind,
  column,
  Editor,
  editorHead,
  editorRef,
  text,
  watchesOwn,
} from "@statewalker/core.kernel/a2ui";
import type { ViewRef } from "@statewalker/core.kernel/views";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID as IMAGE, IMAGE_VIEWER, type ImageMeta, MetaView, ThumbView } from "./api.js";
import { decodePng, encodeJpeg, scale } from "./codec.js";

const Meta = adapterToken<View<Rendition & { body: ImageMeta }>>(`${IMAGE}/meta`);
const Thumbnail = adapterToken<View<Rendition>>(`${IMAGE}/thumbnail`);
const VIEWER = `${IMAGE}/viewer`;
const Viewer = adapterToken<View<ViewRef>>(VIEWER);

// The bitmaps this fragment reads (SIGNATURES); an SVG is text, opened by the text editor.
const IMAGES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

const SIGNATURES: [string, number[]][] = [
  ["PNG", [0x89, 0x50, 0x4e, 0x47]],
  ["JPEG", [0xff, 0xd8, 0xff]],
  ["GIF", [0x47, 0x49, 0x46, 0x38]],
  ["WEBP", [0x52, 0x49, 0x46, 0x46]],
];

const formatOf = (b: Uint8Array) =>
  SIGNATURES.find(([, sig]) => sig.every((x, i) => b[i] === x))?.[0];

const meta = (resource: Resource) =>
  resource.memo(`${IMAGE}/meta`, async (): Promise<ImageMeta> => {
    const bytes = (await resource.require(FileContent).bytes()) ?? new Uint8Array();
    const format = formatOf(bytes);
    if (format === "PNG" && bytes.length >= 24) {
      const view = new DataView(bytes.buffer, bytes.byteOffset); // IHDR: width, height at 16, 20
      return { format, width: view.getUint32(16), height: view.getUint32(20) };
    }
    if (format) return { format, width: 0, height: 0 };
    const content = new TextDecoder().decode(bytes);
    const [, f = "", w = "0", h = "0"] = content.match(/^(\w+) (\d+)x(\d+)/) ?? [];
    return { format: f, width: Number(w), height: Number(h) };
  });

/** A short revision of the bytes (FNV-1a and the length): what changes when the file does. */
function revisionOf(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193);
  return `${(h >>> 0).toString(16)}-${bytes.length}`;
}

/** The viewer's image: the client half's component, reading the view's `uri`. */
const imageViewer = (id: string): Component => ({ id, component: IMAGE_VIEWER });

export const views = () => [
  provide(Meta, {
    level: "resource",
    mime: IMAGES,
    view: MetaView,
    cache: true,
    create: (resource) => ({
      open: async () => ({ mime: "application/json", body: await meta(resource) }),
    }),
  }),
  provide(Thumbnail, {
    level: "resource",
    mime: IMAGES,
    view: ThumbView,
    cache: true,
    create: (resource) => ({
      open: async ({ w = "128" } = {}) => {
        const m = await meta(resource);
        const bytes = (await resource.require(FileContent).bytes()) ?? new Uint8Array();
        if (formatOf(bytes) === "PNG") {
          const small = scale(await decodePng(bytes), Number(w));
          return { mime: "image/jpeg", body: encodeJpeg(small) };
        }
        // a JPEG, GIF or WebP, not decoded here: its format, with no size
        if (!m.width) return { mime: "text/plain", body: `${m.format} image` };
        // the scenario's stand-in ("PNG 1024x768", text): its description
        const width = Math.min(Number(w), m.width);
        const height = Math.round((m.height * width) / m.width);
        return {
          mime: "image/png",
          body: `PNG ${width}x${height} (from ${m.width}x${m.height})`,
        };
      },
    }),
  }),
  provide(Viewer, {
    level: "resource",
    mime: IMAGES,
    title: "Image Viewer",
    view: Editor,
    create: (resource) => ({ open: async () => editorRef(VIEWER, resource.uri) }),
  }),
  viewType({
    type: VIEWER,
    data: ["title", "info", "uri", "mime", "rev", "thumb", "labels"],
    async load(object, { workspace }) {
      const resource = workspace.resource(object.params.uri);
      const m = await meta(resource);
      const bytes = (await resource.require(FileContent).bytes()) ?? new Uint8Array();
      const real = formatOf(bytes);
      object.data.title = resource.path;
      const t = await workspace.require(L10n).translator(IMAGE);
      // the sizes as strings: a pixel count is not grouped ("1024", never "1,024")
      object.data.info = m.width
        ? t("viewer.infoSized", "{format} image, {width} × {height}", {
            format: m.format,
            width: String(m.width),
            height: String(m.height),
          })
        : t("viewer.info", "{format} image", { format: m.format });
      // by reference: the page reads the bytes through the content route
      object.data.uri = real ? resource.uri : "";
      object.data.mime = real ? resource.mime : "";
      // the bytes' revision: a new one makes the page read them again (the uri stays the same)
      object.data.rev = real ? revisionOf(bytes) : "";
      object.data.labels = {
        "viewer.loading": t("viewer.loading", "Loading the image…"),
        "viewer.failed": t("viewer.failed", "The image could not be read."),
      };
      object.data.thumb = real
        ? ""
        : t("viewer.thumbnail", "Thumbnail: {thumb}", {
            thumb: (await resource.view(ThumbView, { w: "256" }).open()).body,
          });
    },
    watches: watchesOwn,
    components: () => [
      column("root", ["head", "info", "image", "thumb"]),
      ...editorHead(bind("/title")),
      text("info", bind("/info")),
      imageViewer("image"),
      text("thumb", bind("/thumb"), "caption"),
    ],
  }),
];
