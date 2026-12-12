// PROTOTYPE fragment: images. Two views of one resource (statewalker-root#705: "a PNG as a smaller
// image, or as metadata JSON"). No server half at all: a fragment may be adapters only.
// The "image" here is text "PNG <w>x<h>" so the prototype needs no codec.
import { column, surface, text } from "../src/a2ui.js";
import { defineFragment } from "../src/fragment.js";

const meta = async (resource) => {
  const text = (await resource.require("files/content").read()) ?? "";
  const [, format, w, h] = text.match(/^(\w+) (\d+)x(\d+)/) ?? [];
  return { format, width: Number(w), height: Number(h) };
};

export default defineFragment({
  id: "org.example.image",
  version: "1.0.0",
  title: "Images",

  adapters: [
    {
      id: "image/meta",
      level: "resource",
      mime: ["image/*"],
      view: "meta",
      create: (resource) => ({
        open: async () => ({
          mime: "application/json",
          body: await resource.memo("image/meta", () => meta(resource)),
        }),
      }),
    },
    {
      id: "image/thumbnail",
      level: "resource",
      mime: ["image/*"],
      view: "thumb",
      create: (resource) => ({
        open: async ({ w = "128" } = {}) => {
          const m = await resource.memo("image/meta", () => meta(resource));
          const width = Math.min(Number(w), m.width);
          const height = Math.round((m.height * width) / m.width);
          return {
            mime: "image/png",
            body: `PNG ${width}x${height} (from ${m.width}x${m.height})`,
          };
        },
      }),
    },
    {
      id: "image/viewer",
      level: "resource",
      mime: ["image/*"],
      view: "editor",
      create: (resource) => ({
        open: async () => {
          const m = await resource.memo("image/meta", () => meta(resource));
          const thumb = await resource.view("thumb", { w: "256" }).open();
          return surface("editor", [
            column("root", ["title", "meta", "thumb"]),
            text("title", resource.path, "h3"),
            text("meta", `${m.format} image, ${m.width} × ${m.height}`),
            text("thumb", `Thumbnail: ${thumb.body}`, "caption"),
          ]);
        },
      }),
    },
  ],
});
