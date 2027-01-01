// The command that translates a document: its dialog, and the job it starts.

import { type ArgsOf, type Ctx, command, fail } from "@statewalker/core.sdk";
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
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { Translate } from "./api.js";
import { DOCUMENTS } from "./documents.js";
import { languageName, named, withoutLanguage } from "./languages.js";
import { documentOf, translates } from "./steps.js";
import { Translations } from "./tokens.js";

interface Wanted {
  to?: string | undefined;
  from?: string | undefined;
  use: "fast" | "strong";
  name?: string | undefined;
}

const known = (language: string) => {
  if (!languageName(language)) throw new Refusing("no-such-language", { language });
  return Intl.getCanonicalLocales(language)[0] as string;
};

async function start(ctx: Ctx, file: Chosen, folder: string, { to, from, use, name }: Wanted) {
  if (!to) throw new Refusing("no-language");
  const language = known(to);
  const spoken = from ? known(from) : undefined;
  const { hash } = await documentOf(ctx.workspace, file.uri, language);
  const extension = file.name.slice(file.name.lastIndexOf("."));
  const own = name?.trim();
  const stem =
    (own?.toLowerCase().endsWith(extension.toLowerCase())
      ? own.slice(0, -extension.length)
      : own) || `${withoutLanguage(file.short)}.${language}`;
  const job = await ctx
    .get(Translations)
    .start(await ctx.t("job", "Translate {name}", { name: file.name }), {
      uri: file.uri,
      hash,
      to: language,
      ...(spoken ? { from: spoken } : {}),
      use,
      folder,
      stem,
    });
  if (ctx.page) {
    const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
    ctx.get(Workbench).notify(
      "info",
      await ctx.t(
        "started",
        "{name} is being translated. You are told when the new file is there.",
        {
          name: file.name,
        },
      ),
      user ? { user } : {},
    );
  }
  return { job };
}

const translate = command(
  Translate,
  answering(Translate, async (ctx, input: ArgsOf<typeof Translate>) => {
    const { to, from, use = "fast", name, choose } = input;
    const uri = input.file ?? ((await selectedOf(ctx, DOCUMENTS))[0] as string);
    const [file] = (await filesAt(ctx, [uri], DOCUMENTS)) as [Chosen];
    const folder = await folderFor(ctx, file, input.folder);
    // said before the person chooses
    if (!(await translates(ctx.workspace))) return fail(Translate, "no-model", {});
    if (!choose) return start(ctx, file, folder, { to, from, use, name });
    const { pieces } = await documentOf(ctx.workspace, file.uri, to ?? "");
    const locale = (await ctx.get(L10n).locale()) || "en";
    const languages = named(locale);
    const own = languages.find(({ value }) => value === to || value === locale);
    const about = await ctx.t(
      "about",
      "The translation is a new file: this one stays as it is. Its words are sent to the model that this workspace's owner chose. Parts to translate: {count}.",
      { count: pieces.length },
    );
    const started = await asking(
      ctx,
      Translate,
      {
        title: await ctx.t("title", "Translate"),
        message: `${file.name}\n\n${about}`,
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
          {
            name: "name",
            label: await ctx.t("name", "Name of the new file"),
            value: name ?? "",
            help: await ctx.t("name.help", "Empty: the name of this one, with the language"),
          },
        ],
      },
      (values) =>
        start(ctx, file, folder, {
          to: values.to,
          from,
          use: values.use === "strong" ? "strong" : "fast",
          name: values.name,
        }),
    );
    return started ?? cancelled;
  }),
);

export const commands = () => [translate];
