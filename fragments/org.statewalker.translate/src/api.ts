// The translate fragment's public contract: documents in other languages, as new files beside
// them, and brought up to date.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.translate";

const { command } = declare(ID);

/** Files times languages, in one call. */
export const MOST = 100;

const optional = <S extends Parameters<typeof s.describe>[0]>(schema: S, description: string) =>
  s.optional(s.describe(schema, description));
const error = (data: Parameters<typeof s.object>[0], description: string) =>
  s.object(data, { description });

/** What stops a translation before it starts. */
const notStarted = {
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
  signed: error({ file: s.string() }, "{file} is signed: a translation would break its signature"),
  "no-words": error({ file: s.string() }, "{file} has no words to translate"),
  "no-such-language": error({ language: s.string() }, 'No language "{language}" is known here'),
  "no-model": error(
    {},
    "No model is set up to translate: the workspace's owner chooses one in Settings, Agents' model",
  ),
  "no-terms": error(
    { file: s.string() },
    "{file} is no table of terms: its first row names the languages by their codes, such as en, de, fr",
  ),
  "too-many": error(
    { most: s.integer() },
    "One call translates up to {most} times: files times languages",
  ),
};
const Job = { job: s.optional(s.string({ description: "The job that writes them" })) };
const Terms = optional(
  s.string(),
  "A table of terms, a CSV or Markdown file's resource URI: a column for each language, named by its code; a word alone in its row stays as it is. When absent, `translation-terms.csv` or `.md` beside the document or in a folder above it",
);

export const Translate = command("translate", {
  title: "Translate…",
  description:
    "Translates documents into other languages, each as a new file beside it, such as `offer.de.docx`: Word (.docx), PowerPoint (.pptx), Markdown, plain text, or subtitles (SRT, WebVTT). Its look, headings, tables, links, code, formulas and times stay as they are, and the originals are not changed. The workspace's own model translates, and follows the project's table of terms. Prefer it to reading a document and writing its translation yourself: nothing is left out, and it needs no room in the conversation. It is a job: it answers at once, and the new files are there when the job is done. To bring a translation up to date after its original changed, use update-translation.",
  categories: ["Files"],
  tags: ["files.write.content"],
  keywords: [
    ...["translation", "language", "localize", "subtitles", "srt", "vtt", "markdown"],
    ...["english", "german", "french", "spanish", "russian", "deepl"],
  ],
  expose: ["agent", "mcp"],
  input: s.strict({
    files: optional(
      s.array(s.string(), { minItems: 1, maxItems: MOST }),
      "The documents' resource URIs; those selected when absent",
    ),
    to: optional(
      s.array(s.string({ maxLength: 20 }), { minItems: 1, maxItems: MOST }),
      "The languages to translate into, by their codes, such as de, fr, pt-BR or zh-Hant; needed unless the person chooses",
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
      "The new file's name, when there is one; that of the document with the language when absent",
    ),
    folder: optional(
      s.string(),
      "The folder the new files go to, its resource URI; that of each document when absent",
    ),
    terms: Terms,
    choose: optional(
      s.boolean(),
      "true: the person chooses in a dialog first. Leave it out when you know what is wanted",
    ),
  }),
  output: s.object({
    ...Job,
    cancelled: s.optional(s.boolean({ description: "The person gave up: nothing is made" })),
  }),
  errors: {
    ...notStarted,
    "no-language": error({}, "Say into which language"),
    unavailable: error({ title: s.string() }, 'unavailable: no page to ask "{title}"'),
  },
});

export const UpdateTranslation = command("update-translation", {
  title: "Update Translation",
  description:
    "Brings translations up to date after their original changed: only what changed is translated anew, and what a person corrected in a translation stays where the original did not change. Give a translation, or an original for all its translations. Where a person changed more than words, the new one is a file beside the old. The job's result says which corrections were replaced, because the original changed there. It knows the files that `translate` wrote, at the addresses they have since.",
  categories: ["Files"],
  tags: ["files.write.content"],
  keywords: ["translation", "update", "refresh", "language", "localize", "sync"],
  expose: ["agent", "mcp"],
  input: s.strict({
    files: optional(
      s.array(s.string(), { minItems: 1, maxItems: MOST }),
      "Translations or originals, their resource URIs; those selected when absent",
    ),
  }),
  output: s.object(Job),
  errors: {
    ...notStarted,
    "no-translation": error(
      { file: s.string() },
      "{file} is not a translation made here, and has none: it may have been moved or renamed since",
    ),
  },
});
