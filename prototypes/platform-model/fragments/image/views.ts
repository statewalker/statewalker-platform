// Three views of one image (statewalker-root#705: "a PNG as a smaller image, or as metadata
// JSON"), plus its "editor". The "image" here is text "PNG <w>x<h>" so the prototype needs no codec.

import { type A2uiMessage, column, surface, text } from "../../src/a2ui/messages.ts";
import { Editor } from "../../src/a2ui/views.ts";
import { provide } from "../../src/model/fragment.ts";
import { adapterToken, type Rendition, type View } from "../../src/model/tokens.ts";
import type { Resource } from "../../src/model/workspace.ts";
import { FileContent } from "../files/api.ts";
import { type ImageMeta, MetaView, ThumbView } from "./api.ts";

const Meta = adapterToken<View<Rendition & { body: ImageMeta }>>("image/meta");
const Thumbnail = adapterToken<View<Rendition>>("image/thumbnail");
const Viewer = adapterToken<View<A2uiMessage[]>>("image/viewer");

const IMAGES = ["image/*"];

const meta = (resource: Resource) =>
  resource.memo("image/meta", async (): Promise<ImageMeta> => {
    const content = (await resource.require(FileContent).text()) ?? "";
    const [, format = "", w = "0", h = "0"] = content.match(/^(\w+) (\d+)x(\d+)/) ?? [];
    return { format, width: Number(w), height: Number(h) };
  });

export const views = () => [
  provide(Meta, {
    level: "resource",
    mime: IMAGES,
    view: MetaView,
    create: (resource) => ({
      open: async () => ({ mime: "application/json", body: await meta(resource) }),
    }),
  }),
  provide(Thumbnail, {
    level: "resource",
    mime: IMAGES,
    view: ThumbView,
    create: (resource) => ({
      open: async ({ w = "128" } = {}) => {
        const m = await meta(resource);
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
    view: Editor,
    create: (resource) => ({
      open: async () => {
        const m = await meta(resource);
        const thumb = await resource.view(ThumbView, { w: "256" }).open();
        return surface("editor", [
          column("root", ["title", "meta", "thumb"]),
          text("title", resource.path, "h3"),
          text("meta", `${m.format} image, ${m.width} × ${m.height}`),
          text("thumb", `Thumbnail: ${thumb.body}`, "caption"),
        ]);
      },
    }),
  }),
];
