// The image-tools fragment's public contract: what is done with pictures. Each command makes new
// files, and leaves the ones it was given as they are.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.image-tools";
const { command } = declare(ID);

const optional = <S extends Parameters<typeof s.describe>[0]>(schema: S, description: string) =>
  s.optional(s.describe(schema, description));
const error = (data: Parameters<typeof s.object>[0], description: string) =>
  s.object(data, { description });

const File = optional(
  s.string(),
  "The picture's resource URI: PNG, JPEG or WebP; the one selected when absent",
);
const Files = optional(
  s.array(s.string(), { minItems: 1, maxItems: 200 }),
  "The pictures' resource URIs: PNG, JPEG or WebP; those selected when absent",
);
const Folder = optional(
  s.string(),
  "The folder the result goes to, its resource URI; that of the first picture when absent",
);
const Name = optional(
  s.string({ maxLength: 200 }),
  "The new file's name; made of the old one's when absent",
);
const Choose = optional(
  s.boolean(),
  "true: the person chooses in a dialog first. Leave it out when you know what is wanted",
);

const Pixels = s.integer({ minimum: 1, maximum: 65_500 });
const Area = s.strict({
  left: s.number({ minimum: 0, maximum: 65_500 }),
  top: s.number({ minimum: 0, maximum: 65_500 }),
  width: s.number({ minimum: 1, maximum: 65_500 }),
  height: s.number({ minimum: 1, maximum: 65_500 }),
});

const Size = {
  uri: s.string({ description: "The new file" }),
  width: s.integer({ description: "In pixels" }),
  height: s.integer(),
};
const Cancelled = s.optional(s.boolean({ description: "The person gave up: nothing was made" }));
/** What comes of one picture. */
const One = s.object({
  uri: s.optional(Size.uri),
  width: s.optional(Size.width),
  height: s.optional(Size.height),
  cancelled: Cancelled,
});
/** What comes of several. */
const Several = s.object({
  files: s.optional(
    s.array(
      s.object({
        ...Size,
        before: s.integer({ description: "The bytes of the picture it was made of" }),
        after: s.integer({ description: "Its bytes" }),
      }),
    ),
  ),
  folder: s.optional(s.string({ description: "The new folder, when there were several pictures" })),
  left: s.optional(
    s.array(s.object({ uri: s.string(), why: s.string() }), {
      description: "Pictures that nothing was made of, and why",
    }),
  ),
  cancelled: Cancelled,
});

/** What a picture can't be worked on for. */
const notWorked = {
  "bad-uri": error({ uri: s.string() }, "Not a resource URI of this workspace: {uri}"),
  "storage-unavailable": error(
    { storage: s.string() },
    "This storage is kept by a browser ({storage}): open the app there",
  ),
  "no-selection": error({}, "Select PNG, JPEG or WebP pictures first"),
  "not-found": error({ uri: s.string() }, "No file {uri}"),
  "not-a-folder": error({ uri: s.string() }, "{uri} is not a folder"),
  "bad-picture": error(
    { file: s.string() },
    "{file} is damaged, or is no PNG, JPEG or WebP picture",
  ),
  "print-colours": error(
    { file: s.string() },
    "{file} is in the colors of print (CMYK), which can't be worked on here",
  ),
  "too-large": error(
    { file: s.string(), megabytes: s.integer(), megapixels: s.integer() },
    "{file} is too large: a picture has at most {megabytes} MB and {megapixels} megapixels",
  ),
  busy: error({}, "Other pictures are being worked on: try again in a minute"),
  "not-on-this-host": error({}, "Pictures can't be worked on where this application runs"),
  unavailable: error({ title: s.string() }, 'unavailable: no page to ask "{title}"'),
};
const moving = {
  moving: error({ file: s.string() }, "{file} is a moving picture, which can't be changed here"),
};
const noArea = {
  "no-area": error(
    { file: s.string(), width: s.integer(), height: s.integer() },
    "The area is not in {file}, which is {width} × {height} pixels large",
  ),
};

const SHARED = { categories: ["Files"], expose: ["agent", "mcp"] } as const;

export const ConvertPictures = command("convert", {
  ...SHARED,
  title: "Convert or Shrink Pictures…",
  description:
    "Writes pictures as JPEG, PNG or WebP, with fewer pixels or a smaller file, or both. What the camera wrote, such as the place, is not in the new files. Several pictures go to a new folder.",
  tags: ["files.write.pictures"],
  keywords: ["image", "photo", "resize", "compress", "smaller", "jpeg", "png", "webp", "format"],
  input: s.strict({
    files: Files,
    format: optional(s.enum(["jpeg", "png", "webp"]), "The pictures' own when absent"),
    quality: optional(
      s.integer({ minimum: 1, maximum: 100 }),
      "Of JPEG and WebP; 80 when absent. WebP with 100 loses nothing",
    ),
    width: optional(Pixels, "At most so many pixels wide. A smaller picture is never made larger"),
    height: optional(Pixels, "At most so many pixels high"),
    folder: Folder,
    choose: Choose,
  }),
  output: Several,
  errors: {
    ...notWorked,
    ...moving,
    "bad-size": error({ size: s.string() }, "{size} is no number of pixels"),
    "no-gain": error({ file: s.string() }, "{file} is already as small as it gets in this quality"),
  },
});

export const CleanPictures = command("clean", {
  ...SHARED,
  title: "Copy Pictures without Place and Camera",
  description:
    "Makes copies of pictures without what cameras and programs wrote into them: the place, the time, the camera, names and comments. Every pixel stays as it is. Several pictures go to a new folder.",
  tags: ["files.write.pictures"],
  keywords: ["image", "photo", "exif", "metadata", "gps", "location", "privacy", "strip"],
  input: s.strict({ files: Files, folder: Folder }),
  output: Several,
  errors: notWorked,
});

export const EditPicture = command("edit", {
  ...SHARED,
  title: "Cut and Turn a Picture…",
  description:
    "Makes a copy of a picture of which a part is kept, turned, or mirrored: first cut, then turned to the right, then mirrored.",
  tags: ["files.write.pictures"],
  keywords: ["image", "photo", "crop", "cut", "rotate", "turn", "flip", "mirror", "square"],
  input: s.strict({
    file: File,
    area: optional(
      Area,
      "The part to keep, in pixels from the upper left corner of the picture as it is shown",
    ),
    shape: optional(
      s.enum(["1:1", "4:3", "3:4", "3:2", "2:3", "16:9", "9:16"]),
      "The largest part of this shape is kept, width to height, from the middle",
    ),
    turn: optional(s.enum([90, 180, 270]), "Degrees to the right"),
    mirror: optional(s.boolean(), "true: left and right change places"),
    name: Name,
    folder: Folder,
    choose: Choose,
  }),
  output: One,
  errors: {
    ...notWorked,
    ...moving,
    ...noArea,
    "no-change": error({}, "Say what to cut, or how to turn it"),
  },
});

export const HideInPicture = command("hide", {
  ...SHARED,
  title: "Hide Parts of a Picture…",
  description:
    "Makes a copy of a picture with parts of it under black boxes, or coarse squares. What was there is not in the new file, nor is what the camera wrote. Take black boxes for words and numbers: squares can give away short ones.",
  tags: ["files.write.pictures"],
  keywords: [
    "image",
    "photo",
    "redact",
    "censor",
    "blur",
    "pixelate",
    "black out",
    "privacy",
    "face",
  ],
  input: s.strict({
    file: File,
    areas: s.describe(
      s.array(Area, { minItems: 1, maxItems: 500 }),
      "The parts, in pixels from the upper left corner of the picture as it is shown",
    ),
    cover: optional(s.enum(["black", "squares"]), "Black boxes when absent"),
    name: Name,
    folder: Folder,
    choose: Choose,
  }),
  output: One,
  errors: { ...notWorked, ...moving, ...noArea },
});

export const WatermarkPictures = command("watermark", {
  ...SHARED,
  title: "Add a Watermark to Pictures…",
  description:
    "Makes copies of pictures with a text, or another picture such as a logo, over them: in a corner, in the middle, or all over. Several pictures go to a new folder.",
  tags: ["files.write.pictures"],
  keywords: ["image", "photo", "watermark", "logo", "copyright", "stamp", "mark", "draft"],
  input: s.strict({
    files: Files,
    text: optional(
      s.string({ minLength: 1, maxLength: 100 }),
      "The text, when there is no picture",
    ),
    picture: optional(
      s.string(),
      "The resource URI of the picture to put over them, such as a logo",
    ),
    place: optional(
      s.enum(["bottom-right", "bottom-left", "top-right", "top-left", "middle", "all"]),
      "Where; below, right when absent. all: again and again over the whole picture",
    ),
    size: optional(
      s.integer({ minimum: 2, maximum: 100 }),
      "How wide it is, in percent of the picture; 30 when absent",
    ),
    strength: optional(
      s.integer({ minimum: 5, maximum: 100 }),
      "In percent; 60 when absent. 100 lets nothing shine through",
    ),
    folder: Folder,
    choose: Choose,
  }),
  output: Several,
  errors: {
    ...notWorked,
    ...moving,
    "no-mark": error({}, "Write a text, or choose a picture"),
    "no-letters": error({}, "The font has no letters for this text: take a picture instead"),
  },
});
