// PROTOTYPE fragment: images. Views only: a fragment may have no server half at all.

import { defineFragment, messages } from "../../src/model/fragment.ts";
import { FileContent } from "../files/api.ts";
import { L10n } from "../l10n/api.ts";
import { IMAGE } from "./api.ts";
import { views } from "./views.ts";

export default defineFragment({
  id: IMAGE,
  version: "1.0.0",
  title: "Images",
  requires: [FileContent, L10n],
  contributes: () => [
    ...views(),
    messages("de", {
      "viewer.infoSized": "{format}-Bild, {width} × {height}",
      "viewer.info": "{format}-Bild",
      "viewer.thumbnail": "Vorschaubild: {thumb}",
    }),
    messages("fr", {
      "viewer.infoSized": "Image {format}, {width} × {height}",
      "viewer.info": "Image {format}",
      "viewer.thumbnail": "Miniature : {thumb}",
    }),
    messages("ru", {
      "viewer.infoSized": "Изображение {format}, {width} × {height}",
      "viewer.info": "Изображение {format}",
      "viewer.thumbnail": "Миниатюра: {thumb}",
    }),
  ],
});
