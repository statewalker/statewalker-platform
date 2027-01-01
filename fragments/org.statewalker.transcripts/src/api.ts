// The transcripts fragment's public contract: what is said in a recording or a video, as a new text
// beside it.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.transcripts";
/** The setting: whether recordings are heard for the search and the assistant. */
export const LISTEN = "listen";

const { command } = declare(ID);

const optional = <S extends Parameters<typeof s.describe>[0]>(schema: S, description: string) =>
  s.optional(s.describe(schema, description));
const error = (data: Parameters<typeof s.object>[0], description: string) =>
  s.object(data, { description });

export const Transcribe = command("transcribe", {
  title: "Transcribe…",
  description:
    "Writes what is said in a recording or a video as a new file: a Markdown text with the times, or subtitles (SRT, WebVTT). It is heard on this application's own host, and takes about half the time the recording lasts. It is a job: it answers at once, and the new file is there when the job is done.",
  categories: ["Files"],
  tags: ["files.write.content"],
  keywords: [
    "transcript",
    "speech",
    "voice",
    "audio",
    "video",
    "recording",
    "meeting",
    "subtitles",
    "captions",
    "srt",
    "vtt",
    "mp3",
    "m4a",
    "mp4",
  ],
  expose: ["agent", "mcp"],
  input: s.strict({
    file: optional(s.string(), "The recording's resource URI; the one selected when absent"),
    format: optional(
      s.enum(["md", "srt", "vtt"]),
      "md: a text in paragraphs with their times; srt or vtt: subtitles. md when absent",
    ),
    language: optional(
      s.string({ maxLength: 3 }),
      "The language spoken, by its code, such as en, de or fr; found when absent",
    ),
    name: optional(
      s.string({ maxLength: 200 }),
      "The new file's name; that of the recording when absent",
    ),
    folder: optional(
      s.string(),
      "The folder the new file goes to, its resource URI; that of the recording when absent",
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
    "no-selection": error({}, "Select a recording or a video first"),
    "not-found": error({ uri: s.string() }, "No file {uri}"),
    "not-a-folder": error({ uri: s.string() }, "{uri} is not a folder"),
    "too-large": error({ gigabytes: s.integer() }, "Files of up to {gigabytes} GB can be heard"),
    "no-such-language": error({ language: s.string() }, 'No language "{language}" is known here'),
    "no-model": error({}, "This application has no speech model, or runs where it can't be used"),
    unavailable: error({ title: s.string() }, 'unavailable: no page to ask "{title}"'),
  },
});
