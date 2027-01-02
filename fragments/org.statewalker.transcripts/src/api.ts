// The transcripts fragment's public contract: what is said in a recording or a video, as a new text
// beside it.

import { SENDS_OUT } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.transcripts";
/** The setting: whether recordings are heard for the search and the assistant. */
export const LISTEN = "listen";

/** The player's component, drawn by the client half (client/client.tsx). */
export const PLAYER = "RecordingPlayer";

const { change, command, key } = declare(ID);

/** The settings of a service that hears in place of our own model: the owner's alone. */
export const SERVICE = {
  kind: "service",
  address: "service-address",
  account: "service-account",
  model: "service-model",
  search: "service-search",
} as const;
/** Their group in the settings, and its row that says where recordings go and sets the key. */
export const SERVICE_SETTINGS = key("speech");
export const SERVICE_KEY_TYPE = key("service-key");
export const ServiceKeyChanged = change<Record<string, never>>("service-key-changed");

const optional = <S extends Parameters<typeof s.describe>[0]>(schema: S, description: string) =>
  s.optional(s.describe(schema, description));
const error = (data: Parameters<typeof s.object>[0], description: string) =>
  s.object(data, { description });

export const Transcribe = command("transcribe", {
  title: "Transcribe…",
  description:
    "Writes what is said in a recording or a video as a new file: a Markdown text with the times, or subtitles (SRT, WebVTT). It is heard on this application's own host, or by the speech service that the workspace's owner chose, and takes up to half the time the recording lasts. It is a job: it answers at once, and the new file is there when the job is done.",
  categories: ["Files"],
  tags: ["files.write.content", SENDS_OUT],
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

/** What is said in a recording, phrase by phrase, as far as it is known: for the player. */
export interface Phrases {
  /** `waiting`: it is heard in its turn; `unheard`: only when somebody asks; `failed`: this host can't
   * hear it; `none`: no recording is heard in this application. `heard` with no phrases: nothing is
   * said in it. */
  state: "heard" | "hearing" | "waiting" | "unheard" | "failed" | "none";
  /** How much of it is heard, from 0 to 1. */
  share: number;
  /** Names the text; and from which phrase on they are here, when the caller has those before. */
  text: string;
  from: number;
  /** The service outside that it would be sent to, were it heard now. */
  to?: string;
  phrases: { start: number; end: number; text: string }[];
}
export const ReadPhrases = command("read-phrases", {
  title: "Phrases of a Recording",
  description:
    "What is said in a recording or a video, phrase by phrase with their times in seconds, as far as it is known. It is for the player: read-document gives the same as a text.",
  categories: ["Files"],
  tags: ["files.read.content"],
  access: "read",
  input: s.strict({
    file: s.string({ description: "The recording's resource URI" }),
    known: optional(
      s.strict({ text: s.string(), count: s.integer({ minimum: 0 }) }),
      "The text the caller has, and how many of its phrases: they are left out",
    ),
  }),
  output: s.object({
    state: s.enum(["heard", "hearing", "waiting", "unheard", "failed", "none"]),
    share: s.number(),
    text: s.string(),
    from: s.integer({ minimum: 0 }),
    to: optional(
      s.string(),
      "The service outside that the recording would be sent to, were it heard now",
    ),
    phrases: s.array(s.object({ start: s.number(), end: s.number(), text: s.string() })),
  }),
  errors: {
    "bad-uri": error({ uri: s.string() }, "Not a resource URI of this workspace: {uri}"),
    "storage-unavailable": error(
      { storage: s.string() },
      "This storage is kept by a browser ({storage}): open the app there",
    ),
    "not-found": error({ uri: s.string() }, "No file {uri}"),
  },
});

/** Keeps the key of the speech service in the owner's vault. */
export const SetServiceKey = command("set-service-key", {
  title: "Set the Speech Service's Key…",
  categories: ["Assistant"],
  tags: ["models.manage"],
  access: "admin",
  input: s.strict({
    key: optional(
      s.string({ pattern: /\S/, maxLength: 4096 }),
      "The service's key; kept in the owner's vault, never shown again. Without it, a dialog asks the person for it",
    ),
  }),
  output: s.object({
    ok: s.boolean({ description: "A key was kept; false when the person gave none" }),
  }),
});

export const ForgetServiceKey = command("forget-service-key", {
  title: "Forget the Speech Service's Key",
  categories: ["Assistant"],
  tags: ["models.manage"],
  access: "admin",
  input: s.strict({ confirm: optional(s.boolean(), "false: without asking the person") }),
  output: s.object({ ok: s.boolean({ description: "false when the person kept it" }) }),
});
