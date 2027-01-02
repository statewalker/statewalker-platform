// What a definition opens in: how its tables stand, whether they follow their files and what is
// missing for it, and what can be done. One for all who read the file, and a view is loaded as the
// runtime: it holds numbers, never the names of files, which not all of them may read. The rows are
// read by each page as its member (client/).

import { type Ctx, plainUri, provide, type View, viewType } from "@statewalker/core.sdk";
import { Editor, editorRef, watchesOwn } from "@statewalker/core.sdk/a2ui";
import { chosen } from "@statewalker/core.sdk/access";
import { declare } from "@statewalker/core.sdk/schema";
import type { ViewRef } from "@statewalker/core.sdk/views";
import { pathOf } from "@statewalker/fragment.sql-tables/sources";
import { MODEL_SETTINGS } from "@statewalker/system.agents/api";
import { missingModel, modelMoves } from "@statewalker/system.agents/no-model";
import { ID as FILES, OpenResource } from "@statewalker/system.files/api";
import { ShowSettings } from "@statewalker/system.workbench/api";
import {
  Ask,
  AskAllow,
  DEFINITION_TYPE,
  ExtractionsChanged,
  Forbid,
  GRID_PANEL,
  ID,
  type Standing,
  Status,
  SUFFIX,
} from "./api.js";
import { lineOf } from "./definition.js";
import { definitionAt, folderOf } from "./fill.js";
import { LABELS, TEXTS } from "./texts.js";

/** What opens a definition's file. */
const DefinitionEditor = declare(ID).adapter<View<ViewRef>>("editor");

/** The editor that shows any file as text. */
const TEXT_EDITOR = `${FILES}/text-editor`;

async function statesOf(ctx: Ctx, { states, files, tokens, job, leftOut, auto }: Standing) {
  const count = (state: string) => states[state] ?? 0;
  const parts = [
    await ctx.t("view.done", "read: {count}", { count: count("done") }),
    count("waiting")
      ? await ctx.t("view.waiting", "not read yet: {count}", { count: count("waiting") })
      : "",
    count("partly")
      ? await ctx.t("view.partly", "read with problems: {count}", { count: count("partly") })
      : "",
    count("failed")
      ? await ctx.t("view.failed", "failed: {count}", { count: count("failed") })
      : "",
    count("no text")
      ? await ctx.t("view.no-text", "without text: {count}", { count: count("no text") })
      : "",
    count("not opened")
      ? await ctx.t("view.not-opened", "not opened: {count}", { count: count("not opened") })
      : "",
    count("other kind")
      ? await ctx.t("view.other-kind", "of another kind: {count}", { count: count("other kind") })
      : "",
    leftOut.length
      ? await ctx.t("view.left-out", "left out: {count}", { count: leftOut.length })
      : "",
  ];
  return [
    `${await ctx.t("view.files", "Files")} · ${parts.filter(Boolean).join(" · ")}`,
    job
      ? auto?.tokens === undefined
        ? await ctx.t("view.working", "The tables are being filled now.")
        : await ctx.t(
            "view.updating",
            "The tables are being updated. A file that was just changed is waited for.",
          )
      : files
        ? await ctx.t("view.cost", "To fill them, the model reads at most about {tokens} tokens.", {
            tokens,
          })
        : "",
  ];
}

/** What the searches of a definition chose, and what they may miss. */
async function foundLine(ctx: Ctx, find: Standing["find"]): Promise<string> {
  if (!find) return "";
  const { opened, others, untested, sample, found } = find;
  return [
    await ctx.t("view.find", "The searches match {opened} files and leave out {others}.", {
      opened,
      others,
    }),
    untested
      ? await ctx.t("view.untested", "{count} are not tested yet.", { count: untested })
      : "",
    !others || untested
      ? ""
      : sample
        ? await ctx.t(
            "view.sample",
            "{sample} of those left out were read as a sample, and {found} had something: at most {share}% of those left out do.",
            { sample, found, share: Math.ceil((find.atMost ?? 1) * 100) },
          )
        : await ctx.t(
            "view.no-sample",
            "None of those left out was read yet, so it is not known what is missed.",
          ),
  ]
    .filter(Boolean)
    .join(" ");
}

async function autoLines(ctx: Ctx, auto: Standing["auto"]): Promise<[string, string]> {
  if (!auto)
    return [
      await ctx.t(
        "view.by-hand",
        'The tables are filled when you ask. To let them follow their files, write "update": "auto" in the definition.',
      ),
      "",
    ];
  const used = { used: auto.used, tokens: auto.tokens ?? 0 };
  const allowed =
    auto.tokens === undefined
      ? ""
      : await ctx.t("view.used", "Used this month: {used} of {tokens} tokens.", used);
  if (!auto.asked)
    return [
      await ctx.t(
        "view.not-asked",
        'Automatic updates are allowed, but the definition does not say "update": "auto".',
      ),
      allowed,
    ];
  if (auto.waits === "permission")
    return [
      await ctx.t(
        "view.permission",
        "The tables do not follow their files yet: an administrator has to allow it, with a limit of tokens a month.",
      ),
      "",
    ];
  if (auto.waits === "run")
    return [
      await ctx.t(
        "view.run",
        "The updates wait: the definition was changed. Fill the tables once by hand, and they follow their files again.",
      ),
      allowed,
    ];
  if (auto.waits === "limit")
    return [
      await ctx.t(
        "view.limit",
        "The updates stopped: the tokens allowed for this month are used up, or too few for the next file.",
      ),
      allowed,
    ];
  if (auto.waits === "model")
    return [await ctx.t("view.model", "The updates stopped: no model is ready."), allowed];
  if (auto.stopped)
    return [
      await ctx.t("view.stopped", "The last update stopped: {why}", { why: auto.stopped }),
      allowed,
    ];
  return [
    await ctx.t(
      "view.follows",
      "The tables follow their files: a changed file is read two minutes after its last change.",
    ),
    allowed,
  ];
}

export const views = () => [
  provide(DefinitionEditor, {
    level: "resource",
    extensions: [SUFFIX],
    title: "Tables from files",
    view: Editor,
    create: (resource) => ({ open: async () => editorRef(DEFINITION_TYPE, resource.uri) }),
  }),
  viewType({
    type: DEFINITION_TYPE,
    title: "Tables from files",
    icon: "table",
    on: [ExtractionsChanged, ...modelMoves()],
    data: [
      "title",
      "uri",
      "rev",
      "usable",
      "working",
      "attention",
      "name",
      "files",
      "find",
      "cost",
      "to",
      "auto",
      "used",
      "labels",
      "may",
      "missing",
      "status",
      // the files it reads, and what `status` was told of
      "reads",
      "seen",
    ],
    async load({ data, params }, ctx) {
      const uri = String(params.uri);
      data.title = ctx.workspace.resource(uri).path;
      data.uri = uri;
      data.labels = Object.fromEntries(
        await Promise.all(
          Object.entries(LABELS).map(async ([key, text]) => [key, await ctx.t(key, text)]),
        ),
      );
      // the page reads the rows as its member
      data.rev = Number(data.rev ?? 0) + 1;
      const found = await definitionAt(ctx, uri);
      const missing = await missingModel(ctx).catch(() => undefined);
      // what was told of another definition, or of a model that is there now, is over
      const seen = JSON.stringify([found?.problems ?? found?.definition, missing?.why]);
      data.status = data.seen === undefined || data.seen === seen ? (data.status ?? "") : "";
      data.seen = seen;
      data.missing = null;
      data.reads = [];
      const broken = !found
        ? [await ctx.t("view.gone", "The file is not there any more.")]
        : found.problems?.map((p) => lineOf(p, found.given));
      if (broken) {
        data.name = await ctx.t("view.broken", "This definition can't be used yet");
        data.files = broken.join("\n");
        Object.assign(data, { find: "", cost: "", to: "", auto: "", used: "", may: {} });
        data.usable = false;
        return;
      }
      data.usable = true;
      const now = await ctx.command(Status)({ definition: uri });
      data.working = !!now.job;
      data.attention = !!(now.auto?.waits || now.auto?.stopped || now.unsent);
      data.reads = found?.problems ? [] : found?.definition.files;
      if (now.files && missing)
        data.missing = { why: missing.why, choose: missing.actions?.[0]?.label ?? "" };
      data.name = (found && !found.problems && found.definition.title) || "";
      [data.files, data.cost] = await statesOf(ctx, now);
      if (!Object.keys(now.states).length && !now.leftOut.length)
        data.files = await ctx.t("view.none", TEXTS["view.none"], {
          files: ((data.reads ?? []) as string[]).join(", "),
        });
      [data.auto, data.used] = await autoLines(ctx, now.auto);
      data.find = await foundLine(ctx, now.find);
      const { to: name, unsent: why } = now;
      data.to = !name
        ? ""
        : why
          ? await ctx.t("problem.unsent", TEXTS["problem.unsent"], { name, why })
          : await ctx.t("view.to", "The rows are also written to the database “{name}”.", { name });
      data.may = {
        allow: !!now.auto?.asked && now.auto.tokens === undefined,
        change: now.auto?.tokens !== undefined,
      };
    },
    // a file that it reads was changed: it is not read yet
    watches: ({ params, data }, uri) => {
      if (watchesOwn({ params: params as { uri?: string } }, uri)) return true;
      const folder = plainUri(folderOf(String(params.uri)));
      const path = pathOf(uri);
      if (!path || plainUri(uri) === folder || plainUri(uri).startsWith(`${folder}/`)) return false;
      return chosen((data.reads ?? []) as string[], path);
    },
    components: () => [{ id: "root", component: GRID_PANEL }],
    readerActions: ["folder", "edit"],
    actions: {
      /** The settings, where the owner chooses the model. */
      async choose({ ctx }) {
        await ctx.runtime.run(ShowSettings, { group: MODEL_SETTINGS });
      },
      async fill({ object, ctx }) {
        const r = await ctx.command(Ask).settle({ definition: String(object.params.uri) });
        // that no model answers is told above, with the button that leads to one
        const told = "error" in r && r.error.code === "no-model" && !!object.data.missing;
        object.data.status = "value" in r || told ? "" : r.error.message;
      },
      async allow({ object, ctx }) {
        const r = await ctx.command(AskAllow).settle({ definition: String(object.params.uri) });
        object.data.status = "value" in r ? "" : r.error.message;
      },
      async forbid({ object, ctx }) {
        const r = await ctx.command(Forbid).settle({ definition: String(object.params.uri) });
        object.data.status = "value" in r ? "" : r.error.message;
      },
      async folder({ object, ctx }) {
        const uri = `${folderOf(String(object.params.uri))}/${folderOf(String(object.params.uri)).split("/").pop()}.database.json`;
        const r = await ctx.command(OpenResource).settle({ uri });
        object.data.status =
          "value" in r ? "" : await ctx.t("view.no-tables", "There are no tables yet.");
      },
      async edit({ object, ctx }) {
        await ctx.command(OpenResource)({ uri: String(object.params.uri), editor: TEXT_EDITOR });
      },
    },
  }),
];
