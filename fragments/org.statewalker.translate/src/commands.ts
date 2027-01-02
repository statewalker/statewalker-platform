// The commands that translate documents and bring translations up to date: the dialog, and the job.

import {
  Access,
  type ArgsOf,
  type Ctx,
  command,
  fail,
  isFail,
  nameOf,
  parentUri,
} from "@statewalker/core.sdk";
import { SaveVersion } from "@statewalker/fragment.doc-versions/api";
import {
  answering,
  asking,
  type Chosen,
  cancelled,
  filesAt,
  folderFor,
  Refusing,
  selectedOf,
} from "@statewalker/fragment.pdf-tools/tools";
import { noModel } from "@statewalker/system.agents/no-model";
import { StatFile } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID, MOST, Translate, UpdateTranslation } from "./api.js";
import { DOCUMENTS } from "./documents.js";
import type { Work } from "./job.js";
import type { Made } from "./keep.js";
import { languageName, named, withoutLanguage } from "./languages.js";
import { documentOf, translates, updateOf } from "./steps.js";
import { readable, termsFor } from "./terms.js";
import { Kept, Translations } from "./tokens.js";

type About = Omit<Made, "pieces">;
interface Wanted {
  to?: readonly string[] | undefined;
  from?: string | undefined;
  use: "fast" | "strong";
  name?: string | undefined;
  folder?: string | undefined;
  terms?: string | undefined;
}

const known = (language: string) => {
  if (!languageName(language)) throw new Refusing("no-such-language", { language });
  return Intl.getCanonicalLocales(language)[0] as string;
};
const callerOf = (ctx: Ctx) => (ctx.caller ? { caller: ctx.caller } : {});

/** Starts the job, and tells the person who waits. */
async function started(ctx: Ctx, works: Work[]): Promise<{ job: string }> {
  const [first] = works as [Work];
  const many = works.length > 1;
  const name = nameOf(first.uri);
  const title = many
    ? await ctx.t("jobs", "Translate {name} and others: {count}", { name, count: works.length })
    : await ctx.t("job", "Translate {name}", { name });
  const job = await ctx.get(Translations).start(title, { works });
  if (ctx.page) {
    const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
    const text = many
      ? await ctx.t(
          "started.many",
          "Files being translated: {count}. You are told when they are there.",
          { count: works.length },
        )
      : await ctx.t(
          "started",
          "{name} is being translated. You are told when the new file is there.",
          { name },
        );
    ctx.get(Workbench).notify("info", text, { ...(user ? { user } : {}), job });
  }
  return { job };
}

async function start(ctx: Ctx, files: readonly Chosen[], wanted: Wanted) {
  const { from, use, name, terms } = wanted;
  const languages = [...new Set((wanted.to ?? []).map(known))];
  if (!languages.length) throw new Refusing("no-language");
  if (files.length * languages.length > MOST) throw new Refusing("too-many", { most: MOST });
  const spoken = from ? { from: known(from) } : {};
  const works: Work[] = [];
  for (const file of files) {
    const folder = await folderFor(ctx, file, wanted.folder);
    const extension = file.name.slice(file.name.lastIndexOf("."));
    for (const to of languages) {
      const { hash } = await documentOf(ctx.workspace, file.uri, to);
      const table = terms ? { given: terms } : {};
      // a table that can't be read is said before the job
      await termsFor(ctx.workspace, file.uri, { to, ...spoken, ...callerOf(ctx), ...table });
      const own = files.length * languages.length === 1 ? name?.trim() : undefined;
      const stem =
        (own?.toLowerCase().endsWith(extension.toLowerCase())
          ? own.slice(0, -extension.length)
          : own) || `${withoutLanguage(file.short)}.${to}`;
      const more = { ...spoken, ...(terms ? { terms } : {}) };
      works.push({ uri: file.uri, hash, to, use, folder, stem, ...more });
    }
  }
  return started(ctx, works);
}

/** Has a version of a file kept, where the application keeps versions of its format. */
async function kept(ctx: Ctx, uri: string): Promise<boolean> {
  if (!ctx.workspace.registry.command(SaveVersion.id)) return false;
  try {
    await ctx.command(SaveVersion)({ uri });
    return true;
  } catch (e) {
    // without one the new text is written beside it
    if (!isFail(e, SaveVersion, "no-format"))
      console.warn(`${ID}: no version of a translation is kept:`, e);
    return false;
  }
}

/** What is to be done to bring a translation up to date. */
async function workOf(ctx: Ctx, { uri, source, to, from, use, terms }: About): Promise<Work> {
  ctx.get(Access).assert(uri, "write", ctx);
  const [original] = (await filesAt(ctx, [source], DOCUMENTS)) as [Chosen];
  const document = await documentOf(ctx.workspace, source, to);
  const more = { ...(from ? { from } : {}), ...(terms ? { terms } : {}) };
  const table = terms ? { given: terms } : {};
  await termsFor(ctx.workspace, source, { to, ...more, ...callerOf(ctx), ...table });
  const old = await updateOf(ctx.workspace, document, uri, ctx.caller);
  // what a person wrote and is replaced can be found in the version
  const keeps = old && !old.plan.more && old.plan.replaced.length && (await kept(ctx, uri));
  const name = nameOf(uri);
  return {
    ...{ uri: original.uri, hash: document.hash, to, use, ...more },
    folder: parentUri(uri),
    stem: name.slice(0, name.lastIndexOf(".")),
    into: { uri, ...(old ? { hash: old.hash } : {}), ...(keeps ? { kept: true } : {}) },
  };
}

const update = command(
  UpdateTranslation,
  answering(UpdateTranslation, async (ctx, { files }: ArgsOf<typeof UpdateTranslation>) => {
    const chosen = await filesAt(ctx, files ?? (await selectedOf(ctx, DOCUMENTS)), DOCUMENTS);
    if (!(await translates(ctx.workspace)))
      return fail(UpdateTranslation, "no-model", await noModel(ctx));
    const store = ctx.workspace.requireFor(Kept, undefined);
    const there = async (uri: string) =>
      readable(ctx.workspace, uri, ctx.caller) &&
      (await ctx.command(StatFile)({ uri })).exists === true;
    /** By its address. `of`: the original that was given; the translation itself was not. */
    const found = new Map<string, { about: About; of?: string }>();
    for (const file of chosen) {
      const before = found.size;
      for (const about of await store.about(file.uri)) {
        const own = about.uri === file.uri;
        if (!own && !(await there(about.uri))) continue;
        // it was written anew beside itself
        if (!own && about.next && (await there(about.next))) continue;
        // who translated it may have read more than the one who asks now, who is told no name of it
        if (
          ![about.source, about.terms ?? about.source].every((uri) =>
            readable(ctx.workspace, uri, ctx.caller),
          )
        )
          continue;
        if (own || !found.has(about.uri))
          found.set(about.uri, { about, ...(own ? {} : { of: file.uri }) });
      }
      if (found.size === before && !found.has(file.uri))
        throw new Refusing("no-translation", { file: file.name });
    }
    if (found.size > MOST) throw new Refusing("too-many", { most: MOST });
    const works: Work[] = [];
    let refused: unknown;
    for (const { about, of } of found.values()) {
      try {
        works.push(await workOf(ctx, about));
      } catch (e) {
        // one of several that the original has does not stop the others
        if (!of) throw e;
        refused ??= e;
      }
    }
    if (!works.length) throw refused;
    return started(ctx, works);
  }),
);

const translate = command(
  Translate,
  answering(Translate, async (ctx, input: ArgsOf<typeof Translate>) => {
    const { to, from, use = "fast", name, folder, terms, choose } = input;
    const files = await filesAt(ctx, input.files ?? (await selectedOf(ctx, DOCUMENTS)), DOCUMENTS);
    for (const file of files) await folderFor(ctx, file, folder);
    // said before the person chooses
    if (!(await translates(ctx.workspace))) return fail(Translate, "no-model", await noModel(ctx));
    if (!choose) return start(ctx, files, { to, from, use, name, folder, terms });
    let count = 0;
    for (const { uri } of files) count += (await documentOf(ctx.workspace, uri, "")).pieces.length;
    const locale = (await ctx.get(L10n).locale()) || "en";
    const languages = named(locale);
    const own = languages.find(({ value }) => value === to?.[0] || value === locale);
    const about = await ctx.t(
      "about",
      "The translation is a new file: this one stays as it is. Its words are sent to the model that this workspace's owner chose. Parts to translate: {count}.",
      { count },
    );
    const its = await asking(
      ctx,
      Translate,
      {
        title: await ctx.t("title", "Translate"),
        message: `${files.map((file) => file.name).join(", ")}\n\n${about}`,
        ok: await ctx.t("ok", "Translate"),
        inputs: [
          {
            name: "to",
            label: await ctx.t("to", "Into"),
            type: "select",
            value: own?.value ?? "en",
            options: languages,
          },
          {
            name: "use",
            label: await ctx.t("use", "Model"),
            type: "select",
            value: use,
            options: [
              { value: "fast", label: await ctx.t("use.fast", "The fast one") },
              {
                value: "strong",
                label: await ctx.t("use.strong", "The strong one: better, slower and dearer"),
              },
            ],
          },
          ...(files.length > 1
            ? []
            : [
                {
                  name: "name",
                  label: await ctx.t("name", "Name of the new file"),
                  value: name ?? "",
                  help: await ctx.t("name.help", "Empty: the name of this one, with the language"),
                },
              ]),
        ],
      },
      (values) =>
        start(ctx, files, {
          to: [values.to ?? ""],
          from,
          folder,
          terms,
          use: values.use === "strong" ? "strong" : "fast",
          name: values.name,
        }),
    );
    return its ?? cancelled;
  }),
);

export const commands = () => [translate, update];
