// The commands of the extractions, and "Fill Tables…" in the menu of a definition. Each reads and
// writes as its caller; filling the tables is a job of theirs.

import { Access, type Ctx, command, fail, Jobs, plainUri, provide } from "@statewalker/core.sdk";
import { noModel } from "@statewalker/system.agents/no-model";
import { type FileAction, FileActions } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  Ask,
  type Definition,
  type FileState,
  ID,
  MAX_TOLD,
  MAX_TRIED,
  Run,
  Status,
  Store,
  SUFFIX,
  Try,
} from "./api.js";
import {
  costOf,
  definitionAt,
  folderOf,
  inTheWay,
  missingOf,
  modelOf,
  planOf,
  readFiles,
  readOne,
  rightsOf,
  tell,
} from "./fill.js";
import { sayIn } from "./texts.js";

const whose = (ctx: Ctx) => (ctx.caller ? (ctx.runtime.principal().user ?? "") : "");

/** What the definition at `uri` says, or the failure of `token` that tells why it can't be used. */
async function read(
  ctx: Ctx,
  token: typeof Run | typeof Try | typeof Status,
  uri: string,
): Promise<Definition> {
  const found = await definitionAt(ctx, uri);
  if (!found) return fail(token, "not-found", { definition: uri });
  if (found.problems)
    return fail(token, "not-a-definition", { definition: uri, problems: found.problems });
  return found.definition;
}

/** The job that fills the tables of `uri` now. */
async function jobOf(ctx: Ctx, uri: string): Promise<string | undefined> {
  const { registry } = ctx.workspace;
  if (!registry.has(Jobs.id)) return undefined;
  // whoever started it: two would write the same files
  const all = await ctx.workspace.requireFor(Jobs, undefined).list({});
  return all.find((j) => j.fragment === ID && j.ended === undefined && j.resources?.includes(uri))
    ?.id;
}

export const commands = () => [
  command(Run, async (ctx, { definition: uri }) => {
    const definition = await read(ctx, Run, uri);
    const folder = folderOf(uri);
    const rights = rightsOf(ctx);
    rights.assert(folder, "write");
    const taken = await inTheWay(ctx, uri, definition);
    if (taken) return fail(Run, "in-the-way", { file: taken });
    const plan = await planOf(ctx, uri, definition);
    if (plan.unreachable.length)
      return fail(Run, "out-of-reach", { projects: plan.unreachable.join(", ") });
    const leftOut = plan.leftOut.length;
    if (!plan.documents.some((d) => d.text)) return fail(Run, "nothing", { leftOut });
    const cost = costOf(await missingOf(ctx, plan));
    if (cost.files && !(await modelOf(ctx.workspace)))
      return fail(Run, "no-model", await noModel(ctx));
    const busy = await jobOf(ctx, uri);
    if (busy) return fail(Run, "busy", { job: busy });
    const say = await sayIn(ctx.workspace);
    const name = definition.title ?? plainUri(folder.slice(folder.lastIndexOf("/") + 1));
    const job = await ctx.get(Store).start(say("job.fill", { name }), { definition: uri });
    // whoever asked sees that something goes on, while the model reads
    if (cost.files)
      await tell(ctx, { user: whose(ctx), job }, say("told.begun", { name, files: cost.files }));
    return { job, folder, ...cost, leftOut };
  }),

  command(Status, async (ctx, { definition: uri }) => {
    const definition = await read(ctx, Status, uri);
    const plan = await planOf(ctx, uri, definition);
    const files = await readFiles(ctx, plan);
    const states: Partial<Record<FileState, number>> = {};
    for (const { state } of files)
      states[state as FileState] = (states[state as FileState] ?? 0) + 1;
    const job = await jobOf(ctx, uri);
    return {
      folder: folderOf(uri),
      states: states as Record<string, number>,
      ...costOf(await missingOf(ctx, plan)),
      ...(job ? { job } : {}),
      incomplete: files
        .flatMap(({ state, problem }, i) => {
          const uri = plan.documents[i]?.uri;
          return state === "done" || !uri
            ? []
            : [{ uri, state: state as FileState, ...(problem ? { problem } : {}) }];
        })
        .slice(0, MAX_TOLD),
      leftOut: plan.leftOut.slice(0, MAX_TOLD),
      ...(plan.more ? { more: true } : {}),
      ...(plan.unreachable.length ? { unreachable: plan.unreachable } : {}),
    };
  }),

  command(Try, async (ctx, { definition: uri, files }) => {
    const definition = await read(ctx, Try, uri);
    const plan = await planOf(ctx, uri, definition);
    const wanted = files && new Set(files.map(plainUri));
    const some = plan.documents
      .filter((d) => d.text && (!wanted || wanted.has(plainUri(d.uri))))
      .slice(0, wanted ? MAX_TRIED : 3);
    if (!some.length) return fail(Try, "nothing", { leftOut: plan.leftOut.length });
    const model = await modelOf(ctx.workspace);
    if (!model) return fail(Try, "no-model", await noModel(ctx));
    const user = whose(ctx);
    let tokens = 0;
    const read_ = await Promise.all(
      some.map(async (document) => {
        const { got } = await readOne(ctx, model, definition, document, plan.units, user);
        for (const { input, output } of Object.values(got.used)) tokens += input + output;
        return {
          uri: document.uri,
          tables: got.tables,
          evidence: got.evidence,
          problems: got.problems,
        };
      }),
    );
    return { files: read_, tokens };
  }),

  command(Ask, async (ctx, { definition: uri }) => {
    const now = await ctx.command(Status)({ definition: uri });
    const { files, tokens, leftOut, unreachable } = now;
    if (unreachable) return fail(Ask, "out-of-reach", { projects: unreachable.join(", ") });
    const user = whose(ctx);
    const answer = await ctx.get(Workbench).ask({
      ...(user && { answeredBy: user }),
      title: await ctx.t("ask.title", "Fill the Tables"),
      message: [
        files
          ? await ctx.t(
              "ask.cost",
              "The model has to read {files} files: at most about {tokens} tokens of text.",
              { files, tokens },
            )
          : await ctx.t("ask.none", "Nothing new has to be read: the tables are written again."),
        ...(leftOut.length
          ? [
              await ctx.t(
                "ask.left-out",
                "{count} files are left out, as some who may read the tables may not read them.",
                { count: leftOut.length },
              ),
            ]
          : []),
      ].join("\n\n"),
      choices: [
        { id: "ok", label: await ctx.t("ask.do", "Fill"), variant: "primary" },
        { id: "cancel", label: await ctx.t("ask.cancel", "Cancel") },
      ],
    });
    if (answer.choice !== "ok") return { cancelled: true as const };
    const { job } = await ctx.command(Run)({ definition: uri });
    return { job };
  }),

  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, { caller }) {
        const [uri, ...others] = uris;
        if (!uri?.endsWith(SUFFIX) || others.length) return [];
        const level = workspace.require(Access).who?.({ caller })?.level;
        if (caller && level === "read") return [];
        const t = await workspace.require(L10n).translator(ID);
        return [
          {
            title: t("action.fill", "Fill Tables…"),
            icon: "table",
            group: "project",
            command: Ask.id,
            args: { definition: uri },
          },
        ] satisfies FileAction[];
      },
    }),
  }),
];
