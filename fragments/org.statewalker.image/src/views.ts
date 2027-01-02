// Three views of one image (statewalker-root#705: "a PNG as a smaller image, or as metadata
// JSON"), plus its "editor", a view object that shows the image. A real image (PNG, JPEG, GIF,
// WebP) is named by its `uri`, never its bytes (statewalker-root#907, ADR
// surface-data-and-editor-races decision 2): the client half reads it through the content route.
// Its size is read from its header (meta.ts); the scenario's stand-in image is text "PNG <w>x<h>",
// so the thumbnail needs no codec.
// Source of the viewer: statewalker-platform apps/files fragments/image-viewer (an <img> over the
// file's blob URL). Dropped: zoom and pan.

import { declare, provide, type Rendition, type View, viewType } from "@statewalker/core.sdk";
import type { Component } from "@statewalker/core.sdk/a2ui";
import {
  bind,
  column,
  Editor,
  editorHead,
  editorRef,
  text,
  watchesOwn,
} from "@statewalker/core.sdk/a2ui";
import type { ViewRef } from "@statewalker/core.sdk/views";
import { FileContent } from "@statewalker/system.files/api";
import {
  ID as IMAGE,
  IMAGE_VIEWER,
  type ImageMeta,
  ImageTools,
  MetaView,
  ThumbView,
} from "./api.js";
import { decodePng, encodeJpeg, scale } from "./codec.js";
import { formatOf, IMAGES, meta } from "./meta.js";

const own = declare(IMAGE);
const Meta = own.adapter<View<Rendition & { body: ImageMeta }>>("meta");
const Thumbnail = own.adapter<View<Rendition>>("thumbnail");
const Viewer = own.adapter<View<ViewRef>>("viewer");
const VIEWER = Viewer.id;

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
        const format = formatOf(bytes);
        if (format === "PNG") {
          const small = scale(await decodePng(bytes), Number(w));
          return { mime: "image/jpeg", body: encodeJpeg(small) };
        }
        // a JPEG, GIF or WebP, not decoded here: its format
        if (format || !m.width) return { mime: "text/plain", body: `${m.format} image` };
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
    data: ["title", "info", "uri", "mime", "rev", "thumb", "labels", "tools"],
    async load(object, ctx) {
      const resource = ctx.workspace.resource(object.params.uri);
      const m = await meta(resource);
      const bytes = (await resource.require(FileContent).bytes()) ?? new Uint8Array();
      const real = formatOf(bytes);
      object.data.title = resource.path;
      // the sizes as strings: a pixel count is not grouped ("1024", never "1,024")
      object.data.info = m.width
        ? await ctx.t("viewer.infoSized", "{format} image, {width} × {height}", {
            format: m.format,
            width: String(m.width),
            height: String(m.height),
          })
        : await ctx.t("viewer.info", "{format} image", { format: m.format });
      // by reference: the page reads the bytes through the content route
      object.data.uri = real ? resource.uri : "";
      object.data.mime = real ? resource.mime : "";
      // the bytes' revision: a new one makes the page read them again (the uri stays the same)
      object.data.rev = real ? revisionOf(bytes) : "";
      object.data.tools =
        real && ctx.workspace.registry.has(ImageTools.id)
          ? await ctx.workspace.require(ImageTools).tools(resource.mime)
          : [];
      object.data.labels = {
        "viewer.loading": await ctx.t("viewer.loading", "Loading the image…"),
        "viewer.mark": await ctx.t("viewer.mark", "Mark areas"),
        "viewer.markHint": await ctx.t(
          "viewer.markHint",
          "Draw boxes on the picture. A click removes one.",
        ),
        "viewer.clear": await ctx.t("viewer.clear", "Clear"),
        "viewer.failed": await ctx.t("viewer.failed", "The image could not be read."),
      };
      object.data.thumb = real
        ? ""
        : await ctx.t("viewer.thumbnail", "Thumbnail: {thumb}", {
            thumb: (await resource.view(ThumbView, { w: "256" }).open()).body,
          });
    },
    // the command itself checks what its caller may do
    readerActions: ["marked"],
    actions: {
      /** The boxes drawn on the picture are given to the command that was chosen for them. */
      async marked({ object, input: { command, areas }, ctx }) {
        const { uri } = object.params;
        const { mime } = ctx.workspace.resource(uri);
        const tools = await ctx.workspace.require(ImageTools).tools(mime);
        // the page names one of the commands it was given, and no other
        if (!tools.some((tool) => tool.command === command)) return;
        await ctx.runtime.run(
          { id: command } as never,
          { file: uri, areas, choose: true } as never,
        );
      },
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
