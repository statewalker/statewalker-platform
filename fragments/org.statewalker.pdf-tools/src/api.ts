// The pdf-tools fragment's public contract: what is done with PDF files. Each command makes a new
// file, or several, and leaves the ones it was given as they are.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.pdf-tools";
const { command } = declare(ID);

/** The most PDFs merged at once. */
export const MAX_FILES = 50;

const optional = <S extends Parameters<typeof s.describe>[0]>(schema: S, description: string) =>
  s.optional(s.describe(schema, description));
const error = (data: Parameters<typeof s.object>[0], description: string) =>
  s.object(data, { description });

const File = s.string({ description: "The PDF's resource URI" });
const Folder = optional(
  s.string(),
  "The folder the result goes to, its resource URI; that of the file when absent",
);
const Pages = { maxLength: 2000 };

/** What a file can't be worked on for, said by its name. */
const notWorked = {
  "bad-uri": error({ uri: s.string() }, "Not a resource URI of this workspace: {uri}"),
  "storage-unavailable": error(
    { storage: s.string() },
    "This storage is kept by a browser ({storage}): open the app there",
  ),
  "no-selection": error({}, "Select PDF files first"),
  "not-found": error({ uri: s.string() }, "No file {uri}"),
  "not-a-folder": error({ uri: s.string() }, "{uri} is not a folder"),
  protected: error({ file: s.string() }, "{file} is protected with a password"),
  damaged: error({ file: s.string() }, "{file} is damaged, or is no PDF"),
  "too-large": error(
    { megabytes: s.integer(), pages: s.integer(), files: s.integer() },
    "Too much at once: at most {megabytes} MB, {pages} pages and {files} files are made",
  ),
  busy: error({}, "Other PDFs are being worked on: try again in a minute"),
  "not-on-this-host": error({}, "PDFs can't be worked on where this application runs"),
  unavailable: error({ title: s.string() }, 'unavailable: no page to ask "{title}"'),
};
/** As above, for pictures. */
const { protected: _, damaged: __, "no-selection": ___, ...notRead } = notWorked;
const notPages = {
  "bad-pages": error({ pages: s.string() }, 'Not pages: "{pages}". Write them as 1-3, 7, 10-'),
  "no-page": error(
    { page: s.string(), count: s.integer() },
    "There is no page {page}: the file has {count}",
  ),
};

const Made = s.object({
  uri: s.string({ description: "The new file" }),
  pages: s.integer({ description: "How many pages it has" }),
});
const Cancelled = s.optional(s.boolean({ description: "The person gave up: nothing was made" }));
const Choose = optional(
  s.boolean(),
  "true: the person chooses in a dialog first. Leave it out when you know what is wanted",
);

export const MergePdfs = command("merge", {
  title: "Merge PDFs…",
  description:
    "Joins PDF files into a new one, in the order given. Links go on working, and each file gets a bookmark with its name.",
  categories: ["Files"],
  tags: ["files.write.pdf"],
  keywords: ["pdf", "combine", "join", "append", "concatenate", "unite"],
  expose: ["agent", "mcp"],
  input: s.strict({
    files: optional(
      s.array(s.string(), { minItems: 2, maxItems: MAX_FILES }),
      "The PDFs' resource URIs, in their order; those selected when absent",
    ),
    name: optional(
      s.string({ maxLength: 200 }),
      "The new file's name; the first one's with \", merged\" when absent",
    ),
    folder: Folder,
    choose: Choose,
  }),
  output: s.object({
    uri: s.optional(s.string({ description: "The new file" })),
    pages: s.optional(s.integer({ description: "How many pages it has" })),
    cancelled: Cancelled,
  }),
  errors: {
    ...notWorked,
    "one-file": error({}, "Select two PDF files or more to merge them"),
  },
});

export const SplitPdf = command("split", {
  title: "Split a PDF…",
  description:
    "Makes several PDF files of one, in a new folder: one for each page, for every so many pages, or for each range given.",
  categories: ["Files"],
  tags: ["files.write.pdf"],
  keywords: ["pdf", "separate", "extract pages", "burst", "divide"],
  expose: ["agent", "mcp"],
  input: s.strict({
    file: s.optional(File),
    every: optional(
      s.integer({ minimum: 1 }),
      "How many pages each file gets; 1 when neither this nor ranges is given",
    ),
    ranges: optional(
      s.string(Pages),
      'Instead: the pages of each file, as "1-3, 4-10, 11-". Each part between commas is a file',
    ),
    folder: Folder,
    choose: Choose,
  }),
  output: s.object({
    folder: s.optional(s.string({ description: "The new folder" })),
    files: s.optional(s.array(Made)),
    cancelled: Cancelled,
  }),
  errors: { ...notWorked, ...notPages },
});

export const ArrangePages = command("arrange", {
  title: "Arrange Pages of a PDF…",
  description:
    "Makes a new PDF of some pages of another: keeps, leaves out, reorders, repeats or turns them. What is left out is not in the new file.",
  categories: ["Files"],
  tags: ["files.write.pdf"],
  keywords: ["pdf", "remove pages", "delete pages", "extract", "reorder", "rotate", "turn"],
  expose: ["agent", "mcp"],
  input: s.strict({
    file: s.optional(File),
    pages: optional(
      s.string(Pages),
      'The pages of the new file, in their order, as "3, 1-2, 8-"; "9-1" goes backwards. All when absent',
    ),
    remove: optional(s.string(Pages), "The pages to leave out, written the same way"),
    turn: optional(
      s.union([s.literal(90), s.literal(180), s.literal(270)]),
      "Degrees to the right",
    ),
    turned: optional(
      s.string(Pages),
      "The pages to turn, by their numbers in the file given; all when absent",
    ),
    name: optional(
      s.string({ maxLength: 200 }),
      "The new file's name; the file's with \", arranged\" when absent",
    ),
    folder: Folder,
    choose: Choose,
  }),
  output: s.object({
    uri: s.optional(s.string({ description: "The new file" })),
    pages: s.optional(s.integer({ description: "How many pages it has" })),
    cancelled: Cancelled,
  }),
  errors: {
    ...notWorked,
    ...notPages,
    "nothing-left": error({}, "No page is left"),
    "nothing-asked": error({}, "Say which pages to keep, to leave out or to turn"),
  },
});

export const CompressPdf = command("compress", {
  title: "Compress a PDF…",
  description:
    "Makes a smaller copy of a PDF: its pictures get fewer pixels and are packed more; its text stays text. Says how large the file was and is. Answers no-gain, and makes nothing, when it is as small as it gets.",
  categories: ["Files"],
  tags: ["files.write.pdf"],
  keywords: ["pdf", "shrink", "reduce", "smaller", "size", "email", "optimize"],
  expose: ["agent", "mcp"],
  input: s.strict({
    file: s.optional(File),
    level: optional(
      s.union([s.literal("small"), s.literal("medium"), s.literal("high")]),
      "How good the pictures stay: small (110 dots an inch, for email), medium (150, for a screen), high (220, for print); medium when absent",
    ),
    name: optional(
      s.string({ maxLength: 200 }),
      "The new file's name; the file's with \", compressed\" when absent",
    ),
    folder: Folder,
    choose: Choose,
  }),
  output: s.object({
    uri: s.optional(s.string({ description: "The new file" })),
    pages: s.optional(s.integer({ description: "How many pages it has" })),
    before: s.optional(s.integer({ description: "The bytes of the file given" })),
    after: s.optional(s.integer({ description: "The bytes of the new one" })),
    cancelled: Cancelled,
  }),
  errors: { ...notWorked, "no-gain": error({}, "It can't be made smaller this way") },
});

export const MakeSearchable = command("make-searchable", {
  title: "Make a Scan Searchable",
  description:
    "Makes a copy of a scanned PDF whose text can be found, marked and copied: the text of its pictures is recognized and laid over them, unseen. The pages look as before, and those that have text are left alone. It is a job: it answers at once, and the new file is there when the job is done.",
  categories: ["Files"],
  tags: ["files.write.pdf"],
  keywords: ["pdf", "scan", "ocr", "recognize", "text", "searchable", "find", "copy"],
  expose: ["agent", "mcp"],
  input: s.strict({
    file: s.optional(File),
    name: optional(
      s.string({ maxLength: 200 }),
      "The new file's name; the file's with \", searchable\" when absent",
    ),
    folder: Folder,
  }),
  output: s.object({
    job: s.string({ description: "The job that makes it" }),
    pages: s.integer({ description: "How many scanned pages it reads" }),
  }),
  errors: {
    ...notWorked,
    "no-scans": error({ file: s.string() }, "Every page of {file} has text already"),
    "no-recognition": error({}, "This application recognizes no text in pictures"),
  },
});

export const PicturesToPdf = command("from-pictures", {
  title: "Pictures to PDF…",
  description:
    "Makes a PDF of PNG and JPEG pictures, one a page, in the order given. Photos stand as the camera held them, and lose nothing.",
  categories: ["Files"],
  tags: ["files.write.pdf"],
  keywords: ["pdf", "image", "photo", "scan", "jpg", "png", "convert"],
  expose: ["agent", "mcp"],
  input: s.strict({
    files: optional(
      s.array(s.string(), { minItems: 1, maxItems: MAX_FILES }),
      "The pictures' resource URIs, in their order; those selected when absent",
    ),
    paper: optional(
      s.union([s.literal("a4"), s.literal("letter"), s.literal("picture")]),
      "The size of each page, upright or on its side as the picture is; picture: that of the picture, at 150 dots an inch. a4 when absent",
    ),
    name: optional(
      s.string({ maxLength: 200 }),
      "The new file's name; the first picture's when absent",
    ),
    folder: Folder,
    choose: Choose,
  }),
  output: s.object({
    uri: s.optional(s.string({ description: "The new file" })),
    pages: s.optional(s.integer({ description: "How many pages it has" })),
    cancelled: Cancelled,
  }),
  errors: {
    ...notRead,
    "no-pictures": error({}, "Select PNG or JPEG pictures first"),
    "bad-picture": error({ file: s.string() }, "{file} is damaged, or is no PNG or JPEG picture"),
  },
});

export const PagesToPictures = command("to-pictures", {
  title: "Pages to Pictures…",
  description:
    "Draws the pages of a PDF as PNG or JPEG pictures, one a page, in a new folder beside it.",
  categories: ["Files"],
  tags: ["files.write.pdf"],
  keywords: ["pdf", "image", "png", "jpg", "export", "screenshot", "convert", "render"],
  expose: ["agent", "mcp"],
  input: s.strict({
    file: s.optional(File),
    pages: optional(s.string(Pages), 'The pages to draw, as "1-3, 7, 10-"; all when absent'),
    format: optional(
      s.union([s.literal("png"), s.literal("jpeg")]),
      "png keeps text sharp, jpeg makes smaller files of photos; png when absent",
    ),
    dots: optional(
      s.integer({ minimum: 36, maximum: 600 }),
      "Dots an inch; 150 when absent. A very large page gets fewer",
    ),
    folder: Folder,
    choose: Choose,
  }),
  output: s.object({
    folder: s.optional(s.string({ description: "The new folder" })),
    files: s.optional(s.array(s.string({ description: "A picture's resource URI" }))),
    cancelled: Cancelled,
  }),
  errors: { ...notWorked, ...notPages },
});

const Length = s.number({ minimum: 0, maximum: 20_000 });
const Area = s.strict({
  page: s.integer({ minimum: 1 }),
  left: s.describe(Length, "From the left edge of the page as it is shown, in points (72 an inch)"),
  top: s.describe(Length, "From its upper edge"),
  width: Length,
  height: Length,
});

export const RedactPdf = command("redact", {
  title: "Black Out in a PDF…",
  description:
    "Makes a copy of a PDF without some of its words, or without what stands in some areas of its pages: black boxes stand there, and what was under them is not in the file. Words go from bookmarks, links and the document's properties too. Comments, attachments and earlier versions are not in the copy, and filled fields become plain text. Nothing is made when a word would still be in it. Words in scans and large pictures are not seen, nor those of fonts that don't say their letters: unread names the pages that have them. Look at these, and black out areas there.",
  categories: ["Files"],
  tags: ["files.write.pdf"],
  keywords: ["pdf", "redact", "black out", "censor", "anonymize", "remove text", "hide", "privacy"],
  expose: ["agent", "mcp"],
  input: s.strict({
    file: s.optional(File),
    words: optional(
      s.array(s.string({ minLength: 1, maxLength: 500 }), { maxItems: 200 }),
      "Words or phrases to take out wherever they are, in any case, also as parts of longer words",
    ),
    whole: optional(s.boolean(), "true: not where they are a part of a longer word"),
    areas: optional(s.array(Area, { maxItems: 1000 }), "Areas of pages to take out"),
    look: optional(
      s.boolean(),
      "true: makes nothing, and answers where the words are, each place with its number",
    ),
    matches: optional(
      s.array(s.integer({ minimum: 1 }), { minItems: 1, maxItems: 5000 }),
      "Only these places on the pages, by the numbers that look gave for the same words; all when absent",
    ),
    name: optional(
      s.string({ maxLength: 200 }),
      "The new file's name; the file's with \", blacked out\" when absent",
    ),
    folder: Folder,
    choose: Choose,
  }),
  output: s.object({
    uri: s.optional(s.string({ description: "The new file" })),
    pages: s.optional(s.integer({ description: "How many pages it has" })),
    found: s.optional(s.integer({ description: "How often the words are on the pages" })),
    missing: s.optional(
      s.array(s.string(), { description: "Those of the words that are nowhere in the file" }),
    ),
    unread: s.optional(
      s.string({
        description:
          "Pages that may show the words still: scans, pages with large pictures, and letters that a font doesn't name. Their words were not seen",
      }),
    ),
    pictures: s.optional(
      s.string({ description: "Pages that could only be kept as pictures in the new file" }),
    ),
    matches: s.optional(
      s.array(
        s.object({
          number: s.integer(),
          page: s.integer(),
          word: s.string(),
          text: s.string({ description: "The words around it" }),
        }),
        { description: "With look: where the words are, the first 2000" },
      ),
    ),
    cancelled: Cancelled,
  }),
  errors: {
    ...notWorked,
    "no-page": notPages["no-page"],
    "nothing-said": error({}, "Say which words or which areas to black out"),
    "none-left": error({}, "No place is left in the list, so nothing would be blacked out"),
    "nothing-found": error(
      { file: s.string(), unread: s.string() },
      "Nothing of it was found in {file}. Words in scans and pictures are not seen",
    ),
    "still-there": error(
      { file: s.string() },
      "Some of it could not be taken out of {file} for sure: nothing was made",
    ),
  },
});

const Answer = s.union([s.string({ maxLength: 20000 }), s.boolean(), s.array(s.string())]);
const notForm = {
  "no-fields": error({ file: s.string() }, "{file} has no fields to fill in"),
};
const Signed = (what: string) => s.optional(s.boolean({ description: what }));

export const ReadForm = command("read-form", {
  title: "List the Fields of a PDF Form",
  description:
    "The fields of a PDF form: their names, what they are for, their kinds, options and present values. Use it before fill-form.",
  categories: ["Files"],
  tags: ["files.read.content"],
  keywords: ["pdf", "form", "fields", "questions", "acroform"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({ file: s.optional(File) }),
  output: s.object({
    fields: s.array(
      s.object({
        name: s.string(),
        label: s.optional(s.string({ description: "What a person is told it is" })),
        type: s.enum(["text", "check", "choice", "choices"]),
        value: Answer,
        options: s.optional(s.array(s.string())),
        other: s.optional(s.boolean({ description: "Other texts than the options are taken" })),
        lines: s.optional(s.boolean({ description: "It takes several lines" })),
        most: s.optional(s.integer({ description: "How many letters it takes" })),
        required: s.optional(s.boolean()),
        fixed: s.optional(s.boolean({ description: "It can't be changed" })),
        page: s.optional(s.integer()),
      }),
    ),
    signed: Signed("It has a digital signature, which does not hold for a filled copy"),
  }),
  errors: { ...notWorked, ...notForm },
});

export const FillForm = command("fill-form", {
  title: "Fill a PDF Form…",
  description:
    "Makes a copy of a PDF form with its fields filled in. Ask read-form for their names first. Calculations of the form are not run.",
  categories: ["Files"],
  tags: ["files.write.pdf"],
  keywords: ["pdf", "form", "fill", "fields", "complete", "answers", "flatten"],
  expose: ["agent", "mcp"],
  input: s.strict({
    file: s.optional(File),
    answers: optional(
      s.record(Answer),
      "By the name of each field: a text, one of its options, a list of them, or true or false for a box to check. Other fields stay as they are",
    ),
    fixed: optional(
      s.boolean(),
      "true: the answers become a part of the pages, and nobody can change them in a PDF program",
    ),
    name: optional(
      s.string({ maxLength: 200 }),
      "The new file's name; the file's with \", filled in\" when absent",
    ),
    folder: Folder,
    choose: Choose,
  }),
  output: s.object({
    uri: s.optional(s.string({ description: "The new file" })),
    pages: s.optional(s.integer({ description: "How many pages it has" })),
    signed: Signed("The file had a digital signature; the copy has none"),
    cancelled: Cancelled,
  }),
  errors: {
    ...notWorked,
    ...notForm,
    "no-field": error({ field: s.string() }, 'The form has no field "{field}"'),
    "read-only-field": error({ field: s.string() }, 'The field "{field}" can\'t be changed'),
    "bad-answer": error(
      { field: s.string(), takes: s.string() },
      'The field "{field}" does not take this. It takes: {takes}',
    ),
    "no-letters": error(
      { field: s.string(), letters: s.string() },
      'The field "{field}" has signs that can\'t be written here: {letters}. Latin, Greek and Cyrillic letters can',
    ),
  },
});

const Point = s.number({ minimum: -100_000, maximum: 100_000 });
/** For people only: neither agents nor MCP reach it. */
export const SignPdf = command("sign", {
  title: "Place a Signature on a PDF…",
  description:
    "Makes a copy of a PDF with a picture of the person's signature on a page, or with lines drawn by hand in the PDF viewer. It is a picture, not a digital signature. Only a person can do it.",
  categories: ["Files"],
  tags: ["files.write.pdf"],
  keywords: ["pdf", "signature", "sign", "stamp", "picture", "handwriting"],
  input: s.strict({
    file: s.optional(File),
    picture: optional(s.string(), "The resource URI of a PNG or JPEG picture of the signature"),
    areas: optional(s.array(Area, { minItems: 1, maxItems: 1 }), "Where it goes"),
    page: optional(s.integer({ minimum: 1 }), "Without an area: the page; the last when absent"),
    corner: optional(
      s.enum([
        "bottom-right",
        "bottom",
        "bottom-left",
        "right",
        "middle",
        "left",
        "top-right",
        "top",
        "top-left",
      ]),
      "Without an area: where on the page",
    ),
    width: optional(s.number({ minimum: 5, maximum: 2000 }), "Without an area: its width in mm"),
    strokes: optional(
      s.array(
        s.object({
          page: s.integer({ minimum: 1 }),
          points: s.array(Point, { minItems: 2, maxItems: 20_000 }),
        }),
        { minItems: 1, maxItems: 2000 },
      ),
      "Instead of a picture: lines on pages as they are shown, x and y of each point in points from the upper left corner",
    ),
    name: optional(
      s.string({ maxLength: 200 }),
      "The new file's name; the file's with \", signed\" when absent",
    ),
    folder: Folder,
    choose: Choose,
  }),
  output: s.object({
    uri: s.optional(s.string({ description: "The new file" })),
    pages: s.optional(s.integer({ description: "How many pages it has" })),
    signed: Signed("The file had a digital signature; the copy has none"),
    cancelled: Cancelled,
  }),
  errors: {
    ...notWorked,
    "no-page": notPages["no-page"],
    "bad-picture": error({ file: s.string() }, "{file} is damaged, or is no PNG or JPEG picture"),
    "no-picture": error(
      {},
      "No PNG or JPEG picture lies beside the PDF. Put one of your signature there, or open the PDF and sign by hand in the viewer",
    ),
    "picture-needed": error({}, "Choose the picture of your signature"),
  },
});

/** They have no password among their input: a dialog asks for it, so no list of calls has it, and no
 * agent is given it. For the same reason neither agents nor MCP reach them. */
const byPerson = "Asks the person in a dialog; the password is no argument.";

export const ProtectPdf = command("protect", {
  title: "Protect a PDF…",
  description: `Makes a copy of a PDF that only a password opens (AES-256), and that may be printed and copied or not. ${byPerson}`,
  categories: ["Files"],
  tags: ["files.write.pdf"],
  keywords: ["pdf", "password", "encrypt", "lock", "secure", "restrict"],
  input: s.strict({
    file: s.optional(File),
    name: optional(
      s.string({ maxLength: 200 }),
      "The new file's name; the file's with \", protected\" when absent",
    ),
    folder: Folder,
  }),
  output: s.object({
    uri: s.optional(s.string({ description: "The new file" })),
    pages: s.optional(s.integer({ description: "How many pages it has" })),
    cancelled: Cancelled,
  }),
  errors: {
    ...notWorked,
    "no-password": error({}, "Type a password"),
    "passwords-differ": error({}, "The two passwords are not the same. Type both again"),
    "second-password": error(
      {},
      "A file that may not be printed or copied needs a second password, other than the first, that lifts these limits",
    ),
    "long-password": error({}, "The password is too long: at most 127 letters without accents"),
  },
});

export const UnprotectPdf = command("unprotect", {
  title: "Copy a PDF without Its Password…",
  description: `Makes a copy of a protected PDF that opens without a password, for a person who knows it. ${byPerson}`,
  categories: ["Files"],
  tags: ["files.write.pdf"],
  keywords: ["pdf", "password", "decrypt", "unlock", "open", "remove password"],
  input: s.strict({
    file: s.optional(File),
    name: optional(
      s.string({ maxLength: 200 }),
      "The new file's name; the file's with \", without password\" when absent",
    ),
    folder: Folder,
  }),
  output: s.object({
    uri: s.optional(s.string({ description: "The new file" })),
    pages: s.optional(s.integer({ description: "How many pages it has" })),
    cancelled: Cancelled,
  }),
  errors: {
    ...notWorked,
    "wrong-password": error({}, "This password does not open it"),
    "not-protected": error({ file: s.string() }, "{file} has no password"),
    limited: error(
      { file: s.string() },
      "{file} limits what may be done with it. Type the password that lifts the limits, not the one that only opens it",
    ),
  },
});
