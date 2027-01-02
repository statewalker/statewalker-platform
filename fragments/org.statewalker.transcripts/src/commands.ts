// The command that transcribes a recording, and the steps of its job (job.ts).

import {
  Access,
  type ArgsOf,
  type Ctx,
  clock,
  command,
  fail,
  Jobs,
  nameOf,
  type StepScope,
  type Workspace,
} from "@statewalker/core.sdk";
import { type Part, part } from "@statewalker/fragment.ocr/background";
import { lending } from "@statewalker/fragment.ocr/ranges";
import {
  answering,
  asking,
  type Chosen,
  cancelled,
  filesAt,
  folderFor,
  Refusing,
  selectedOf,
  withFreeName,
} from "@statewalker/fragment.pdf-tools/tools";
import { FileContent, OpenResource } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID, ReadPhrases, Transcribe } from "./api.js";
import type { Transcribed, TranscribeParams } from "./job.js";
import { LANGUAGES } from "./languages.js";
import { LIMITS } from "./limits.js";
import {
  background,
  changed,
  documentAt,
  identified,
  identifiedAs,
  listens,
  RECORDINGS,
} from "./listening.js";
import { type Refusal, type Refused, ServiceRefused } from "./service.js";
import { Listener, type Sound, type State, Transcriber, TranscriptJobs } from "./tokens.js";
import { keyed, serviceFor } from "./way.js";
import { asMarkdown, asSrt, asVtt, type Format } from "./written.js";

const userOf = (ctx: Ctx) => {
  const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
  return user ? { user } : {};
};
const textsOf = (ws: Workspace) => ws.require(L10n).translator(ID);
const soundOf = ({ hash, language }: Pick<TranscribeParams, "hash" | "language">): Sound => ({
  hash,
  ...(language ? { language } : {}),
});

/** Languages that browsers have no names for. */
const RARE: Record<string, string> = {
  ba: "Bashkir",
  bo: "Tibetan",
  br: "Breton",
  fo: "Faroese",
  haw: "Hawaiian",
  ht: "Haitian Creole",
  jv: "Javanese",
  la: "Latin",
  lb: "Luxembourgish",
  ln: "Lingala",
  mg: "Malagasy",
  mi: "Māori",
  nn: "Norwegian Nynorsk",
  oc: "Occitan",
  sa: "Sanskrit",
  sn: "Shona",
  su: "Sundanese",
  tl: "Tagalog",
  tt: "Tatar",
};
/** The languages by their names in `locale`, as people look for them. */
function named(locale: string): { value: string; label: string }[] {
  const names = new Intl.DisplayNames([locale || "en", "en"], { type: "language" });
  return LANGUAGES.map((value) => {
    // Whisper's own code for Javanese
    const code = value === "jw" ? "jv" : value;
    const its = names.of(code) ?? code;
    const label = its === code ? (RARE[code] ?? code) : its;
    return { value, label: label.charAt(0).toLocaleUpperCase(locale || "en") + label.slice(1) };
  }).sort((a, b) => a.label.localeCompare(b.label, locale || "en"));
}

/** In the dialog, where a choice has to have a value: the language is found. */
const FOUND = "found";

interface Wanted {
  format: Format;
  language?: string | undefined;
  name?: string | undefined;
}

async function start(ctx: Ctx, file: Chosen, folder: string, { format, language, name }: Wanted) {
  if (language && !LANGUAGES.includes(language))
    throw new Refusing("no-such-language", { language });
  const its = await identified(file.content);
  if (!its) throw new Refusing("not-found", { uri: file.uri });
  const stem =
    name
      ?.trim()
      .replace(/\.(md|srt|vtt)$/i, "")
      .trim() || file.short;
  const params: TranscribeParams = {
    uri: file.uri,
    hash: its.hash,
    ...(language ? { language } : {}),
    format,
    folder,
    stem,
  };
  if (!(await ctx.get(Transcriber).look(soundOf(params)))) throw new Refusing("no-model");
  const title = await ctx.t("job", "Transcribe {name}", { name: file.name });
  const job = await ctx.get(TranscriptJobs).start(title, params);
  if (ctx.page)
    ctx.get(Workbench).notify(
      "info",
      await ctx.t("started", "{name} is being transcribed. You are told when the text is there.", {
        name: file.name,
      }),
      { ...userOf(ctx), job },
    );
  return { job };
}

const transcribe = command(
  Transcribe,
  answering(Transcribe, async (ctx, input: ArgsOf<typeof Transcribe>) => {
    const { format = "md", language, name, choose } = input;
    const uri = input.file ?? ((await selectedOf(ctx, RECORDINGS))[0] as string);
    const [file] = (await filesAt(ctx, [uri], RECORDINGS)) as [Chosen];
    const folder = await folderFor(ctx, file, input.folder);
    if (file.size > LIMITS.size)
      throw new Refusing("too-large", { gigabytes: Math.floor(LIMITS.size / 1024 ** 3) });
    const { workspace: ws } = ctx;
    // said before the person chooses
    if (!ws.registry.has(Jobs.id) || !(await ctx.get(Transcriber).look({ hash: "none" })))
      return fail(Transcribe, "no-model", {});
    if (!choose) return start(ctx, file, folder, { format, language, name });
    const locale = await ws.require(L10n).locale();
    const to = await hostFor(ws);
    const about = to
      ? await ctx.t(
          "about.service",
          "What is said is written as a new file. The sound is sent to {host}, the speech service that this workspace's owner chose.",
          { host: to },
        )
      : await ctx.t(
          "about",
          "What is said is written as a new file, on this application's own host: the recording is sent to nobody. It takes about half the time the recording lasts.",
        );
    const started = await asking(
      ctx,
      Transcribe,
      {
        title: await ctx.t("title", "Transcribe"),
        message: `${file.name}\n\n${about}`,
        ok: await ctx.t("ok", "Transcribe"),
        inputs: [
          {
            name: "format",
            label: await ctx.t("format", "Write"),
            type: "select",
            value: format,
            options: [
              { value: "md", label: await ctx.t("format.md", "A text with times (Markdown)") },
              { value: "srt", label: await ctx.t("format.srt", "Subtitles (SRT)") },
              { value: "vtt", label: await ctx.t("format.vtt", "Subtitles for the web (WebVTT)") },
            ],
          },
          {
            name: "language",
            label: await ctx.t("language", "Language spoken"),
            type: "select",
            value: language ?? FOUND,
            options: [
              { value: FOUND, label: await ctx.t("language.found", "Find it out") },
              ...named(locale),
            ],
          },
          {
            name: "name",
            label: await ctx.t("name", "Name of the new file"),
            value: name ?? file.short,
          },
        ],
      },
      (values) =>
        start(ctx, file, folder, {
          format: (values.format || "md") as Format,
          language: values.language === FOUND ? undefined : values.language,
          name: values.name,
        }),
    );
    return started ?? cancelled;
  }),
);

/** Where a recording is sent that a person has heard; undefined when it stays here. */
async function hostFor(ws: Workspace): Promise<string | undefined> {
  const service = await serviceFor(ws, "person");
  return service && new URL(service.address).host;
}

/** Whether a job works on the recording that somebody had heard: one that ended leaves a part of it. */
const beingHeard = async (ws: Workspace, uri: string) =>
  (await ws.require(Jobs).list({})).some(
    (job) => job.fragment === ID && job.ended === undefined && job.resources?.includes(uri),
  );

/** Has the recording heard now, and its text kept: for the player. */
export async function hearNow(ctx: Ctx, uri: string): Promise<void> {
  const [file] = (await filesAt(ctx, [uri], RECORDINGS)) as [Chosen];
  const its = file.size <= LIMITS.size ? await identified(file.content) : undefined;
  if (!its) return;
  const title = await ctx.t("job", "Transcribe {name}", { name: file.name });
  await ctx.get(TranscriptJobs).start(title, { uri, hash: its.hash, folder: "", stem: "" });
}

const readPhrases = command(
  ReadPhrases,
  answering(ReadPhrases, async (ctx, { file: uri, known }) => {
    const { workspace: ws } = ctx;
    const [file] = (await filesAt(ctx, [uri], RECORDINGS)) as [Chosen];
    const nothing = { share: 0, text: "", from: 0, phrases: [] };
    const hash =
      ws.registry.has(Jobs.id) && file.size <= LIMITS.size
        ? await identifiedAs(uri, file.content)
        : undefined;
    if (!hash) return { state: "none" as const, ...nothing };
    const server = ws.requireFor(Listener, undefined);
    let found = await server.phrases(hash, known);
    if (found && found.state !== "heard" && (await beingHeard(ws, uri)))
      found = { ...found, state: "hearing" };
    if (found?.state === "unheard" && (await listens(ws))) {
      // it waits from now on, as one that the search reads
      await documentAt(ws, uri).catch(() => undefined);
      found = await server.phrases(hash, known);
    }
    if (!found) return { state: "none" as const, ...nothing };
    const to = await hostFor(ws);
    return to ? { ...found, to } : found;
  }),
);

/** The recording, which the one who asked may still read, and which is still what it was. */
async function still({ workspace: ws, caller }: StepScope, params: TranscribeParams) {
  if (caller) ws.require(Access).assert(params.uri, "read", { caller });
  const content = ws.resource(params.uri).require(FileContent);
  const its = await identified(content);
  if (its?.hash === params.hash) return { content, size: its.size };
  const t = await textsOf(ws);
  throw new Error(
    t("changed", "{name} was changed or removed meanwhile", { name: nameOf(params.uri) }),
  );
}

const TROUBLE: Record<Exclude<NonNullable<State["trouble"]>, "too-long">, string> = {
  "no-sound": "{name} has no sound",
  "unknown-sound": "The sound of {name} is of a kind that can't be read here",
  damaged: "{name} can't be read: it is damaged",
};

const REFUSED: Record<Refusal, string> = {
  key: "{name} was not transcribed: {host} refuses the key ({detail}). The workspace's owner sets it in Settings, Speech service",
  locked:
    "{name} was not transcribed: the key of {host} is in the vault of the workspace's owner, who has to open this application first",
  limit:
    "{name} was not transcribed: {host} takes no more now ({detail}). Try again later: what was heard is kept",
  unreachable:
    "{name} was not transcribed: {host} gives no answer ({detail}). Try again later: what was heard is kept",
  refused: "{name} was not transcribed: {host} refuses it ({detail})",
};

export const steps = {
  /** Hears a part of what waits for the search. Only the runtime starts that job: it reads files
   * whoever asked for them may not see. */
  async part({ workspace, caller }: StepScope): Promise<Part> {
    if (caller) throw new Error("Recordings are heard for the search by the runtime's own job");
    // turned off meanwhile: what waits stays, and is heard once it is asked for again
    if (!(await listens(workspace))) return { done: true, count: 0, left: 0 };
    return part(workspace, background(workspace));
  },

  /** Hears a part of it. */
  async hear(scope: StepScope, params: TranscribeParams): Promise<State> {
    const { workspace: ws } = scope;
    const { content, size } = await still(scope, params);
    const transcriber = ws.requireFor(Transcriber, undefined);
    let service = await serviceFor(ws, "person");
    try {
      service &&= await keyed(ws, service);
    } catch (e) {
      if (!(e instanceof ServiceRefused)) throw e;
      const state = await transcriber.look(soundOf(params));
      return { done: false, heard: 0, share: 0, ...state, refused: e.refused };
    }
    const state = await lending(content, size, (file) =>
      transcriber.hear(soundOf(params), file, undefined, service),
    );
    if (state.done) await changed(ws, params.hash);
    const { trouble } = state;
    if (trouble && trouble !== "too-long") {
      const t = await textsOf(ws);
      const name = nameOf(params.uri);
      const why = t(`trouble.${trouble}`, TROUBLE[trouble], { name });
      tell(scope, "warning", why, params.uri, t("open", "Open"));
    }
    return state;
  },

  /** Writes the new file. */
  async write(scope: StepScope, params: TranscribeParams): Promise<Transcribed> {
    const { workspace: ws, caller } = scope;
    const { format, folder, stem } = params;
    const t = await textsOf(ws);
    const name = nameOf(params.uri);
    if (params.refused) {
      const { why, host, detail = "" } = params.refused satisfies Refused;
      const said = t(`refused.${why}`, REFUSED[why], { name, host, detail });
      tell(scope, "warning", said, params.uri, t("open", "Open"));
      return { refused: why };
    }
    if (!format) return { kept: true };
    const transcriber = ws.requireFor(Transcriber, undefined);
    const state = await transcriber.look(soundOf(params));
    // it was told already
    if (state?.trouble && state.trouble !== "too-long") return { nothing: true };
    const phrases = await transcriber.text(soundOf(params));
    if (!phrases.length) {
      tell(
        scope,
        "warning",
        t("nothing", "Nothing is said in {name}", { name }),
        params.uri,
        t("open", "Open"),
      );
      return { nothing: true };
    }
    const long = clock(state?.seconds ?? state?.heard ?? 0);
    const text =
      format === "srt"
        ? asSrt(phrases)
        : format === "vtt"
          ? asVtt(phrases)
          : asMarkdown(
              phrases,
              stem,
              t(
                "text.about",
                "What is said in {name} ({long}), written by a machine: check what matters.",
                { name, long },
              ),
            );
    const uri = await withFreeName(
      { workspace: ws, ...(caller ? { caller } : {}) },
      folder,
      stem,
      `.${format}`,
      async (uri) => {
        await ws.resource(uri).require(FileContent).write(new TextEncoder().encode(text));
        return uri;
      },
    );
    const made = t("made", "{name} is transcribed", { name });
    const cut =
      state?.trouble === "too-long"
        ? `. ${t("cut", "Only its first {hours} hours were heard", { hours: LIMITS.seconds / 3600 })}`
        : "";
    tell(scope, "success", made + cut, uri, t("open", "Open"));
    return { uri };
  },
};

function tell(
  { workspace, job }: StepScope,
  level: "success" | "warning",
  text: string,
  uri: string,
  open: string,
) {
  workspace.require(Workbench).notify(level, text, {
    ...(job.starter ? { user: job.starter } : {}),
    actions: [{ label: open, command: OpenResource.id, args: { uri } }],
  });
}

export const commands = () => [transcribe, readPhrases];
