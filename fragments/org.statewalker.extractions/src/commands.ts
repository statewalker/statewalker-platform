// The commands of the extractions, and "Fill Tables…" in the menu of a definition. Each reads and
// writes as its caller; filling the tables is a job of theirs.

import {
  Access,
  type Ctx,
  command,
  fail,
  Jobs,
  plainUri,
  provide,
  uriPath,
} from "@statewalker/core.sdk";
import { agentOf, heldToPart } from "@statewalker/core.sdk/access";
import { pathOf as collectionPath } from "@statewalker/fragment.collections/collection";
import { pathOf } from "@statewalker/fragment.sql-tables/sources";
import { Unanswered } from "@statewalker/system.agents/data";
import { noModel } from "@statewalker/system.agents/no-model";
import { type FileAction, FileActions } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { agentMay } from "@statewalker/system.workbench/undo";
import {
  Allow,
  Ask,
  AskAllow,
  type Definition,
  type FileState,
  Forbid,
  ID,
  MAX_TOKENS,
  MAX_TOLD,
  MAX_TRIED,
  Run,
  Status,
  Store,
  SUFFIX,
  Suggest,
  Try,
} from "./api.js";
import {
  agreedOf,
  costOf,
  databaseOf,
  definitionAt,
  folderOf,
  foundOf,
  inform,
  inTheWay,
  missingOf,
  modelOf,
  planOf,
  projectAt,
  readFiles,
  readOne,
  rightsOf,
  tell,
  textOf,
} from "./fill.js";
import { autoOf, jobOf } from "./follow.js";
import { suggest } from "./suggest.js";
import { sayIn } from "./texts.js";

const whose = (ctx: Ctx) => (ctx.caller ? (ctx.runtime.principal().user ?? "") : "");

/** What the definition at `uri` says, or the failure of `token` that tells why it can't be used. */
async function read(
  ctx: Ctx,
  token: typeof Run | typeof Ask | typeof Try | typeof Status | typeof Allow | typeof AskAllow,
  uri: string,
): Promise<Definition> {
  const found = await definitionAt(ctx, uri);
  if (!found) return fail(token, "not-found", { definition: uri });
  if (found.problems)
    return fail(token, "not-a-definition", { definition: uri, problems: found.problems });
  return found.definition;
}

/** The first place a definition reads, or the folder of its tables, that an agent held to chosen files
 * reaches only in part. */
function beyond(ctx: Ctx, uri: string, { files, to }: Definition): string | undefined {
  const { agent } = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }) : {};
  if (agent === undefined || !agentOf(agent).within.length) return undefined;
  // its scripts read the databases of a project, and they are for all of it
  const project = projectAt(ctx.workspace, uri);
  if (to !== undefined && heldToPart(agent, project)) return plainUri(project);
  for (const file of files) {
    if (file.startsWith("!")) continue;
    const names = file.split("/").filter(Boolean);
    const mask = names.findIndex((name) => /[*?]/.test(name));
    const place = (mask < 0 ? names : names.slice(0, mask)).join("/");
    if (heldToPart(agent, `resource://${uriPath(place)}`)) return file;
  }
  return heldToPart(agent, folderOf(uri)) ? plainUri(folderOf(uri)) : undefined;
}

/** Ends an update that nobody asked for, if `job` is one: it may wait for files to rest. */
async function ends(ctx: Ctx, uri: string, job: string): Promise<boolean> {
  if ((await ctx.get(Store).followed())[uri]?.job !== job) return false;
  await ctx.workspace.requireFor(Jobs, undefined).cancel(job);
  return true;
}

export const commands = () => [
  command(Run, async (ctx, { definition: uri }) => {
    const definition = await read(ctx, Run, uri);
    // the tables are written whole: made by one who sees a part, they would lose the others' rows
    const held = beyond(ctx, uri, definition);
    if (held) return fail(Run, "held", { file: held });
    const folder = folderOf(uri);
    const rights = rightsOf(ctx);
    rights.assert(folder, "write");
    const { to } = definition;
    if (to !== undefined) {
      const project = projectAt(ctx.workspace, uri);
      const database = await databaseOf(ctx.workspace, project, to);
      if ("refused" in database)
        return fail(Run, "no-database", { name: to, reason: database.refused });
    }
    const taken = await inTheWay(ctx, uri, definition);
    if (taken) return fail(Run, "in-the-way", { file: taken });
    const plan = await planOf(ctx, uri, definition);
    if (plan.unreachable.length)
      return fail(Run, "out-of-reach", { projects: plan.unreachable.join(", ") });
    const leftOut = plan.leftOut.length;
    if (plan.found?.noMeaning) return fail(Run, "no-meaning", {});
    if (!plan.documents.some((d) => d.text)) return fail(Run, "nothing", { leftOut });
    const cost = costOf(await missingOf(ctx, plan));
    if ((cost.files || plan.found?.untested) && !(await modelOf(ctx.workspace)))
      return fail(Run, "no-model", await noModel(ctx));
    // what the folder gets is made here again at any time; a database is read by others meanwhile
    if (to !== undefined)
      await agentMay(ctx, async () => ({
        title: await ctx.t("agent.title", "Change the Database “{name}”?", { name: to }),
        message: await ctx.t(
          "agent.message",
          "An agent asks to write the rows of {file} there: the tables the database has from this definition are changed, and no others.",
          { file: pathOf(uri) },
        ),
        yes: await ctx.t("agent.ok", "Change"),
      }));
    const busy = await jobOf(ctx.workspace, uri);
    if (busy && !(await ends(ctx, uri, busy))) return fail(Run, "busy", { job: busy });
    const agreed = agreedOf(definition);
    const say = await sayIn(ctx.workspace);
    const name = definition.title ?? plainUri(folder.slice(folder.lastIndexOf("/") + 1));
    const job = await ctx.get(Store).start(say("job.fill", { name }), { definition: uri, agreed });
    await ctx.get(Store).note(uri, { agreed });
    // whoever asked sees that something goes on, while the model reads
    if (cost.files)
      await inform(ctx, { user: whose(ctx), job }, say("told.begun", { name, files: cost.files }));
    return { job, folder, ...cost, leftOut };
  }),

  command(Status, async (ctx, { definition: uri }) => {
    const definition = await read(ctx, Status, uri);
    const plan = await planOf(ctx, uri, definition);
    const files = await readFiles(ctx, plan, uri);
    const states: Partial<Record<FileState, number>> = {};
    for (const { state } of files)
      states[state as FileState] = (states[state as FileState] ?? 0) + 1;
    const job = await jobOf(ctx.workspace, uri);
    const missing = await missingOf(ctx, plan);
    const unsent = (await ctx.get(Store).followed())[uri]?.unsent;
    const auto = await autoOf(ctx, uri, definition, missing);
    return {
      folder: folderOf(uri),
      states: states as Record<string, number>,
      ...costOf(missing),
      ...(job ? { job } : {}),
      ...(auto ? { auto } : {}),
      ...(definition.to === undefined ? {} : { to: definition.to, ...(unsent ? { unsent } : {}) }),
      ...(plan.found ? { find: foundOf(plan, files) } : {}),
      incomplete: files
        .flatMap(({ state, problem }, i) => {
          const uri = plan.documents[i]?.uri;
          return ["done", "not opened", "other kind"].includes(state) || !uri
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
    const hit = ({ text }: (typeof plan.documents)[number]) =>
      Number(!!text && !!plan.found?.hits.has(text.key));
    const some = plan.documents
      // those that its searches match tell more
      .toSorted((a, b) => hit(b) - hit(a))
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

  command(Suggest, async (ctx, { files: given, wish }) => {
    // as a definition has them: the agent's shell makes addresses of paths. One that is no path stays,
    // and is refused below: dropped, a file that it leaves out would be read
    const files = given.map((file) => collectionPath(file) ?? file);
    // told to the caller alone: what they may read is enough
    const asked = { files, tables: {} };
    const plan = await planOf(ctx, `resource://-/-${SUFFIX}`, asked, () => true);
    const all = plan.documents.filter((d) => d.text);
    if (!all.length) return fail(Suggest, "nothing", { leftOut: 0 });
    const model = await modelOf(ctx.workspace);
    if (!model) return fail(Suggest, "no-model", await noModel(ctx));
    // the first, one of the middle and the last: neighbours are often alike
    const some = [...new Set([0, all.length >> 1, all.length - 1])].map(
      (i) => all[i] as (typeof all)[number],
    );
    const samples = await Promise.all(
      some.map(async (d) => ({ path: d.path, text: await textOf(ctx, d) })),
    );
    let tokens = 0;
    const counted: Pick<typeof model, "step"> = {
      async step(step, options) {
        const answer = await model.step(step, options);
        tokens += (answer.used?.input ?? 0) + (answer.used?.output ?? 0);
        return answer;
      },
    };
    const user = whose(ctx);
    const got = await suggest(
      counted,
      { files, samples, ...(wish === undefined ? {} : { wish }) },
      { for: ID, ...(user && { caller: user }) },
    ).catch((e) => {
      if (e instanceof Unanswered) return { problems: [{ at: "", message: e.message }] };
      throw e;
    });
    if ("problems" in got)
      return fail(Suggest, "no-answer", {
        reason: got.problems.map((p) => `${p.at} ${p.message}`.trim()).join("; "),
      });
    return { definition: got.definition, read: some.map((d) => d.uri), tokens };
  }),

  command(Ask, async (ctx, { definition: uri }) => {
    const definition = await read(ctx, Ask, uri);
    const { files, tokens, states, leftOut, to, unreachable, find } = await ctx.command(Status)({
      definition: uri,
    });
    if (unreachable) return fail(Ask, "out-of-reach", { projects: unreachable.join(", ") });
    // what would stop it is told before anything is promised
    if (!Object.keys(states).length && !leftOut.length)
      return fail(Ask, "no-files", { files: definition.files.join(", ") });
    if ((files || find?.untested) && !(await modelOf(ctx.workspace)))
      return fail(Ask, "no-model", await noModel(ctx));
    const user = whose(ctx);
    const answer = await ctx.get(Workbench).ask({
      ...(user && { answeredBy: user }),
      title: await ctx.t("ask.title", "Fill the Tables"),
      message: [
        files
          ? await ctx.t(
              "ask.cost",
              "Files the model has to read: {files}, at most about {tokens} tokens of text.",
              { files, tokens },
            )
          : await ctx.t("ask.none", "Nothing new has to be read: the tables are written again."),
        ...(to
          ? [
              await ctx.t(
                "ask.to",
                "The rows are also written to the database “{name}”: the tables it has from this definition are changed, and no others.",
                { name: to },
              ),
            ]
          : []),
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
    const r = await ctx.command(Run).settle({ definition: uri });
    if ("value" in r) return { job: r.value.job };
    // its failures are this one's too: the page tells them in words
    const { error } = r;
    if (error.code === "internal") throw new Error(error.message);
    return fail(Ask, error.code as "nothing", error.data as { leftOut: number });
  }),

  command(Allow, async (ctx, { definition: uri, tokens }) => {
    const agreed = agreedOf(await read(ctx, Allow, uri));
    // looked at now: files may have changed before
    await ctx.get(Store).note(uri, { tokens, agreed, changed: true });
    tell(ctx, uri, "problems");
    return { ok: true as const };
  }),

  command(AskAllow, async (ctx, { definition: uri }) => {
    await read(ctx, AskAllow, uri);
    const { auto, tokens: cost } = await ctx.command(Status)({ definition: uri });
    const user = whose(ctx);
    const { choice, values } = await ctx.get(Workbench).ask({
      ...(user && { answeredBy: user }),
      title: await ctx.t("allow.title", "Allow Automatic Updates"),
      message: await ctx.t(
        "allow.message",
        "The model reads a file again two minutes after its last change, with nobody asking. What is not read yet takes at most about {cost} tokens of text. When the tokens you allow for a month are used up, the tables stay as they are until the next month.",
        { cost },
      ),
      inputs: [
        {
          name: "tokens",
          label: await ctx.t("allow.tokens", "Tokens a month, read and written"),
          value: String(auto?.tokens ?? Math.max(1_000_000, cost * 2)),
          required: true,
        },
      ],
      choices: [
        { id: "ok", label: await ctx.t("allow.do", "Allow"), variant: "primary" },
        { id: "cancel", label: await ctx.t("ask.cancel", "Cancel") },
      ],
    });
    if (choice !== "ok") return { cancelled: true as const };
    const tokens = Number(String(values.tokens).replace(/[\s\u202f\u00a0]/g, ""));
    if (!Number.isInteger(tokens) || tokens < 1 || tokens > MAX_TOKENS)
      return fail(AskAllow, "not-a-number", {});
    await ctx.command(Allow)({ definition: uri, tokens });
    return {};
  }),

  // a definition that is gone or broken is forbidden too
  command(Forbid, async (ctx, { definition: uri }) => {
    const job = await jobOf(ctx.workspace, uri);
    if (job) await ends(ctx, uri, job);
    await ctx.get(Store).note(uri, { tokens: null, changed: null, stopped: null });
    tell(ctx, uri, "problems");
    return { ok: true as const };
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
