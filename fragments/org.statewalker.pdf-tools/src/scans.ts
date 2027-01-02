// The command that makes a scan searchable, and the steps of its job (scan-job.ts).

import {
  Access,
  type Ctx,
  command,
  fail,
  Jobs,
  nameOf,
  type StepScope,
  type Workspace,
} from "@statewalker/core.sdk";
import { type PictureFile, RECOGNIZED_PAGES, TextRecognition } from "@statewalker/fragment.ocr/api";
import { type PdfText, PdfTexts } from "@statewalker/fragment.pdf/api";
import { FileContent, OpenResource } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID, MakeSearchable } from "./api.js";
import { folderFor, pdfsAt, Refusing, run, withFreeName } from "./files.js";
import type { TextOfPage } from "./layer.js";
import { bytesAs, type Chosen, known } from "./lend.js";
import { LIMITS } from "./limits.js";
import { answering, selected, stemOf } from "./making.js";
import type { ScanMade, ScanParams } from "./scan-job.js";
import { ScanJobs } from "./tokens.js";

/** The pages whose lines are asked for at once. */
const AT_ONCE = 25;

/** What tells a file as it is from what it is later. */
const versionOf = async ({ files, path }: FileContent) => {
  const stats = await files.stats(path);
  return stats?.kind === "file" ? `${stats.size} ${stats.lastModified}` : "";
};

const asked = ({ uri, pages }: ScanParams): PictureFile => ({ uri, kind: "pdf", pages });

const READ: Partial<Record<Extract<PdfText, { reason: unknown }>["reason"], string>> = {
  protected: "protected",
  damaged: "damaged",
  "too-large": "too-large",
  "not-on-this-host": "not-on-this-host",
};
/** The pages of `pdf` that have no text. */
async function scansIn(ctx: Ctx, pdf: Chosen): Promise<number[]> {
  const text = await ctx.workspace.requireFor(PdfTexts, undefined).read(pdf.uri);
  if (!text) throw new Refusing("not-found", { uri: pdf.uri });
  if ("reason" in text) {
    const code = READ[text.reason] ?? "busy";
    throw new Refusing(
      code,
      code === "too-large"
        ? { megabytes: LIMITS.size / 1024 ** 2, pages: LIMITS.pages, files: 1 }
        : { file: pdf.name },
    );
  }
  return text.pages.flatMap((page, i) => (page.length ? [] : [i + 1]));
}

/** The job that is at work on the file already. */
async function running(ctx: Ctx, uri: string): Promise<string | undefined> {
  const all = await ctx.workspace.require(Jobs).list(ctx.caller ? { caller: ctx.caller } : {});
  return all.find((j) => j.fragment === ID && j.ended === undefined && j.resources?.includes(uri))
    ?.id;
}

const makeSearchable = command(
  MakeSearchable,
  answering(MakeSearchable, async (ctx, { file, name, folder }) => {
    const [pdf] = (await pdfsAt(ctx, [file ?? ((await selected(ctx))[0] as string)])) as [Chosen];
    const into = await folderFor(ctx, pdf, folder);
    const { workspace: ws } = ctx;
    const recognition = ws.getFor(TextRecognition, undefined);
    if (!recognition || !ws.getFor(PdfTexts, undefined) || !ws.registry.has(Jobs.id))
      return fail(MakeSearchable, "no-recognition", {});
    if (pdf.size > LIMITS.size)
      throw new Refusing("too-large", {
        megabytes: LIMITS.size / 1024 ** 2,
        pages: LIMITS.pages,
        files: 1,
      });
    const pages = await scansIn(ctx, pdf);
    if (!pages.length) return fail(MakeSearchable, "no-scans", { file: pdf.name });
    // the rest would stay without text
    if (pages.length > RECOGNIZED_PAGES)
      throw new Refusing("too-large", {
        megabytes: LIMITS.size / 1024 ** 2,
        pages: RECOGNIZED_PAGES,
        files: 1,
      });
    const at = await running(ctx, pdf.uri);
    if (at) return { job: at, pages: pages.length };
    const own = await ctx.t("searchable", "{name}, searchable", { name: pdf.short });
    const params: ScanParams = {
      uri: pdf.uri,
      version: await versionOf(pdf.content),
      pages,
      folder: into,
      stem: stemOf(name) || own,
    };
    // refused now, not by the job
    if (!(await recognition.prepare(asked(params))))
      return fail(MakeSearchable, "no-recognition", {});
    const title = await ctx.t("searchable.job", "Make {name} searchable", { name: pdf.name });
    const job = await ctx.get(ScanJobs).start(title, params);
    if (ctx.page)
      ctx
        .get(Workbench)
        .notify(
          "info",
          await ctx.t(
            "searchable.started",
            pages.length === 1
              ? "The text of 1 scanned page is being recognized. You are told when the copy is there."
              : "The text of {pages} scanned pages is being recognized. You are told when the copy is there.",
            { pages: pages.length },
          ),
          { ...userOf(ctx), job },
        );
    return { job, pages: pages.length };
  }),
);

const userOf = (ctx: Ctx) => {
  const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
  return user ? { user } : {};
};

const textsOf = (ws: Workspace) => ws.require(L10n).translator(ID);

/** The PDF, which the one who asked may still read, and which is still what it was. */
async function still({ workspace: ws, caller }: StepScope, params: ScanParams) {
  if (caller) ws.require(Access).assert(params.uri, "read", { caller });
  const content = ws.resource(params.uri).require(FileContent);
  if ((await versionOf(content)) === params.version) return content;
  const t = await textsOf(ws);
  throw new Error(
    t("searchable.changed", "{name} was changed or removed meanwhile", {
      name: nameOf(params.uri),
    }),
  );
}

export const steps = {
  /** How many of its pages wait for their text. */
  async left(scope: StepScope, params: ScanParams): Promise<number> {
    await still(scope, params);
    const { workspace: ws } = scope;
    const found = await ws.getFor(TextRecognition, undefined)?.prepare(asked(params));
    if (found) return found.waiting;
    const t = await textsOf(ws);
    throw new Error(
      t("error.no-recognition", "This application recognizes no text in pictures", {}),
    );
  },

  /** The copy, with its text. */
  async make(scope: StepScope, params: ScanParams): Promise<ScanMade> {
    const { workspace: ws, caller } = scope;
    const content = await still(scope, params);
    const t = await textsOf(ws);
    const name = nameOf(params.uri);
    const tell = (level: "success" | "warning", text: string, uri: string) =>
      ws.require(Workbench).notify(level, text, {
        ...(scope.job.starter ? { user: scope.job.starter } : {}),
        actions: [{ label: t("open", "Open"), command: OpenResource.id, args: { uri } }],
      });

    const text: TextOfPage[] = [];
    const recognition = ws.requireFor(TextRecognition, undefined);
    for (let i = 0; i < params.pages.length; i += AT_ONCE)
      text.push(
        ...(await recognition.places({
          ...asked(params),
          pages: params.pages.slice(i, i + AT_ONCE),
        })),
      );
    const stats = await content.files.stats(content.path);
    const size = stats?.kind === "file" ? stats.size : 0;
    const pdf: Chosen = { uri: params.uri, size, name, stem: name, short: name, content };
    const layer = bytesAs("text.json", new TextEncoder().encode(JSON.stringify(text)));
    let made: { uri: string; pages: number; signed?: boolean } | undefined;
    try {
      await run({ workspace: ws }, [pdf, layer], { do: "layer" }, ({ count, signed }, write) =>
        withFreeName(
          { workspace: ws, ...(caller ? { caller } : {}) },
          params.folder,
          params.stem,
          ".pdf",
          async (uri) => {
            await write(uri);
            made = { uri, pages: count, ...(signed ? { signed } : {}) };
          },
        ),
      );
    } catch (e) {
      const why = known(e);
      if (why?.code === "no-text") {
        tell("warning", t("searchable.none", "No text was found in {name}", { name }), params.uri);
        return { nothing: true };
      }
      if (!why) throw e;
      const said = MakeSearchable.errors?.[why.code as keyof typeof MakeSearchable.errors];
      const english = (said as { description?: string } | undefined)?.description ?? why.code;
      throw new Error(t(`error.${why.code}`, english, why.data ?? {}));
    }
    if (!made) throw new Error("No file was made");
    const { uri, pages, signed } = made;
    const done = t(
      "searchable.made",
      pages === 1
        ? "{name} is made: the text of 1 page can be found and copied"
        : "{name} is made: the text of {pages} pages can be found and copied",
      { name: nameOf(uri), pages },
    );
    const gone = signed
      ? `. ${t("sign.gone", "The digital signature of the original is not in the copy")}`
      : "";
    tell("success", `${done}${gone}`, uri);
    return { uri, pages };
  },
};

export const scanCommands = () => [makeSearchable];
