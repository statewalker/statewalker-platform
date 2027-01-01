// The translate fragment's public contract: a document in another language, as a new file beside it.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.translate";

const { command } = declare(ID);

const optional = <S extends Parameters<typeof s.describe>[0]>(schema: S, description: string) =>
  s.optional(s.describe(schema, description));
const error = (data: Parameters<typeof s.object>[0], description: string) =>
  s.object(data, { description });

export const Translate = command("translate", {
  title: "Translate…",
  description:
    "Translates a document into another language as a new file beside it, such as `offer.de.docx`: Word (.docx), PowerPoint (.pptx), Markdown, plain text, or subtitles (SRT, WebVTT). Its look, headings, tables, links, code, formulas and times stay as they are, and the original is not changed. The workspace's own model translates it. Prefer it to reading a document and writing its translation yourself: nothing is left out, and it needs no room in the conversation. It is a job: it answers at once, and the new file is there when the job is done.",
  categories: ["Files"],
  tags: ["files.write.content"],
  keywords: [
    ...["translation", "language", "localize", "subtitles", "srt", "vtt", "markdown"],
    ...["english", "german", "french", "spanish", "russian", "deepl"],
  ],
  expose: ["agent", "mcp"],
  input: s.strict({
    file: optional(s.string(), "The document's resource URI; the one selected when absent"),
    to: optional(
      s.string({ maxLength: 20 }),
      "The language to translate into, by its code, such as de, fr, pt-BR or zh-Hant; needed unless the person chooses",
    ),
    from: optional(
      s.string({ maxLength: 20 }),
      "The language of the document, by its code; the model sees it itself when absent",
    ),
    use: optional(
      s.enum(["fast", "strong"]),
      "Which of the workspace's models: fast (when absent) costs less, strong writes better",
    ),
    name: optional(
      s.string({ maxLength: 200 }),
      "The new file's name; that of the document with the language when absent",
    ),
    folder: optional(
      s.string(),
      "The folder the new file goes to, its resource URI; that of the document when absent",
    ),
    choose: optional(
      s.boolean(),
      "true: the person chooses in a dialog first. Leave it out when you know what is wanted",
    ),
  }),
  output: s.object({
    job: s.optional(s.string({ description: "The job that writes it" })),
    cancelled: s.optional(s.boolean({ description: "The person gave up: nothing is made" })),
  }),
  errors: {
    "bad-uri": error({ uri: s.string() }, "Not a resource URI of this workspace: {uri}"),
    "storage-unavailable": error(
      { storage: s.string() },
      "This storage is kept by a browser ({storage}): open the app there",
    ),
    "no-selection": error(
      {},
      "Select a document first: Word, PowerPoint, Markdown, a text or subtitles",
    ),
    "not-found": error({ uri: s.string() }, "No file {uri}"),
    "not-a-folder": error({ uri: s.string() }, "{uri} is not a folder"),
    "too-large": error(
      { letters: s.integer() },
      "Documents of up to {letters} letters can be translated",
    ),
    "not-readable": error(
      { file: s.string() },
      "{file} can't be read: it is damaged, protected with a password, or no text in UTF-8",
    ),
    signed: error(
      { file: s.string() },
      "{file} is signed: a translation would break its signature",
    ),
    "no-words": error({ file: s.string() }, "{file} has no words to translate"),
    "no-language": error({}, "Say into which language"),
    "no-such-language": error({ language: s.string() }, 'No language "{language}" is known here'),
    "no-model": error(
      {},
      "No model is set up to translate: the workspace's owner chooses one in Settings, Agents' model",
    ),
    unavailable: error({ title: s.string() }, 'unavailable: no page to ask "{title}"'),
  },
});
