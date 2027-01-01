// What the help says of the picture tools. English here; the other languages are the sidecar's,
// under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import {
  CleanPictures,
  ConvertPictures,
  EditPicture,
  HideInPicture,
  WatermarkPictures,
} from "./api.js";

export const toolsHelp: HelpContribution = {
  topics: [
    {
      id: "image-tools",
      group: "files",
      title: "Shrink, convert, cut and mark pictures",
      text: `The menu of a PNG, JPEG or WebP picture in the explorer has an entry **Picture**. Each of its tools makes a new file beside the picture, which stays as it is. Select several pictures first, and their copies go to a new folder.

- **Convert or Shrink…** writes them as JPEG, PNG or WebP, with fewer pixels or a smaller file. You are told how much smaller it became.
- **Cut and Turn…** keeps a square or another shape from the middle, turns the picture and mirrors it.
- **Add a Watermark…** puts a text, or a picture such as a logo, in a corner, in the middle or all over.
- **Copy without Place and Camera** leaves out what the camera and programs wrote into the file: where and when it was taken, with which camera, names and comments. The picture itself stays as it is.

For a part of a picture, open it, choose **Mark areas** and draw boxes:

- **Hide…** puts black boxes or coarse squares there. What was under them is not in the new file. Take black boxes for words and numbers: squares can give them away.
- **Cut to This…** keeps the box, when there is one.

The other tools leave out the place and the camera too. The assistant can do the same: "make these photos 1600 pixels wide", "a square of the logo".

A picture has at most 60 MB and 40 megapixels. Moving pictures, and HEIC photos of an iPhone, can't be worked on.`,
      keywords: [
        "picture",
        "photo",
        "image",
        "resize",
        "smaller",
        "convert",
        "webp",
        "jpeg",
        "png",
        "crop",
        "rotate",
        "mirror",
        "watermark",
        "logo",
        "blur",
        "hide",
        "location",
        "camera",
      ],
      commands: [
        ConvertPictures.id,
        EditPicture.id,
        HideInPicture.id,
        WatermarkPictures.id,
        CleanPictures.id,
      ],
    },
  ],
};
