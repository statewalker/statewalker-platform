// The assistant's commands, for the Chat view, the menu and the JSON API; ask-user and
// get-context for agents too. Each in one declaration (ADR fragment-declaration-api), its
// adapters reached through `ctx.get`, acting as its caller.

import {
  type CommandScope,
  type CommandToken,
  type Ctx,
  command,
  commandCard,
  fail,
  Views,
  withCaller,
} from "@statewalker/core.sdk";
import { onlyReading, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { FindCommands, MAX_COMMANDS } from "@statewalker/fragment.search/api";
import { type AgentMember, Agents, type AgentsApi, Model } from "@statewalker/system.agents/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { confirmed } from "@statewalker/system.workbench/undo";
import {
  AgentContext,
  type AgentContextApi,
  AnswerApproval,
  Approvals,
  AskConnection,
  AskUser,
  ChooseCommands,
  ClearSession,
  Drafts,
  FirstQuestions,
  GetContext,
  GiveConnections,
  Grants,
  History,
  ID,
  ListConnections,
  ListReads,
  MAX_READS_TOLD,
  Questions,
  type QuestionsApi,
  ReadSkill,
  Reads,
  RunTurn,
  Send,
  ShowRunChange,
  StopTurn,
  Suggested,
  Transcripts,
  UndoRun,
  UndoSeries,
  WaitingCalls,
} from "./api.js";
import { chooseStep, chosenOf, MAX_READ } from "./choose.js";
import { connectionsIn } from "./outside.js";
import { undoSeries } from "./series.js";
import { hookOf, progressOf, stopTurn, turnHost, withCommands } from "./session.js";
import { readSkill, skillsOf } from "./skills.js";
import { GIVEN } from "./tools.js";

/** Whose session a command works on: its caller's. The runtime's own work (no caller: an
 * in-process call) has its own, "". */
export const whose = (scope: CommandScope): string =>
  scope.caller ? (scope.runtime.principal().user ?? "") : "";

/** The runtime's agents (system.agents, statewalker/statewalker-root#940), when its host runs the
 * harness and the owner chose a model; otherwise why not (plain Node runs no harness, the ADR
 * platform-ai-on-statewalker-ai), so a turn says so plainly. */
async function agentsOf(ctx: Ctx): Promise<{ agents?: AgentsApi; reason: string }> {
  if (!ctx.workspace.registry.has(Agents.id))
    return { reason: "No agents in this application: it does not include system.agents" };
  const agents = ctx.get(Agents);
  const status = await agents.status();
  return status.available && status.configured
    ? { agents, reason: "" }
    : { reason: status.reason ?? "The agents cannot answer here" };
}

/** The runtime's agents for a turn of `token`: fails `unavailable`, with why, where none run. */
async function ready(ctx: Ctx, token: typeof Send | typeof RunTurn | typeof AnswerApproval) {
  const { agents, reason } = await agentsOf(ctx);
  return agents ?? fail(token, "unavailable", { reason });
}

/** The caller as a member the agents run for. */
function memberOf(scope: CommandScope): AgentMember {
  if (!scope.caller) throw new Error("An agent session is a member's: no caller");
  const { user, level, agent } = scope.runtime.principal({ caller: scope.caller });
  return { user, level, caller: scope.caller, ...(agent !== undefined ? { agent } : {}) };
}

/** The answers to `names`, from what the person gave. */
const answersOf = (names: string[], values: Record<string, unknown>) =>
  Object.fromEntries(names.map((n) => [n, String(values[n] ?? "")]));

/** At most this many first questions: a glance, not a list to read. */
const MAX_QUESTIONS = 4;

/** The turn's own refusal: with no page to open the owner's vault, `token` fails `unavailable`. */
const why =
  (token: Parameters<typeof ready>[1]) =>
  (e: Error & { code?: unknown }): never => {
    if (e?.code === "unavailable") fail(token, "unavailable", { reason: e.message });
    throw e;
  };

/** Tells the hooks of a turn that failed, then why it did. */
const over = (failed: () => Promise<void>, fails: (e: Error) => never) => async (e: Error) => {
  await failed();
  return fails(e);
};

/** One question of each fragment in turn, so the first one does not fill the list. */
export const interleave = (lists: readonly string[][], max: number): string[] => {
  const longest = Math.max(0, ...lists.map((l) => l.length));
  const mixed = Array.from({ length: longest }, (_, i) => lists.flatMap((l) => l.slice(i, i + 1)));
  return [...new Set(mixed.flat())].slice(0, max);
};

export const commands = () => [
  command(Send, async (ctx, { text, stream }) => {
    const said = text.trim();
    // the turn's progress goes to `stream` while it runs; its events are kept when it ends
    const user = whose(ctx);
    const agents = await ready(ctx, Send);
    const { ended, failed, modeNow, ...host } = turnHost(ctx, said);
    const events = await ended(
      (await withCommands(ctx))(
        await agents
          .send(memberOf(ctx), said, await progressOf(ctx, stream), {
            ...host,
            mode: await modeNow(),
          })
          .catch(over(failed, why(Send))),
      ),
    );
    // what was said, for the chat that takes it over; the session itself is the harness's
    await ctx.get(Transcripts).append(user, events);
    return { events };
  }),
  command(Approvals, async (ctx) => {
    const { agents } = await agentsOf(ctx);
    if (!agents || !ctx.caller) return { approvals: [] };
    const approvals = await agents.approvals(memberOf(ctx));
    return { approvals: approvals.map(({ thread: _, ...approval }) => approval) };
  }),
  command(AnswerApproval, async (ctx, { id, allow, stream }) => {
    const agents = await ready(ctx, AnswerApproval);
    const user = whose(ctx);
    const asked = (await agents.approvals(memberOf(ctx))).find((a) => a.id === id);
    const { ended, failed, modeNow, ...host } = turnHost(ctx, "", asked?.thread, {
      answering: true,
      approved: allow ? asked?.reason : undefined,
    });
    const events = await ended(
      (await withCommands(ctx))(
        await agents
          .answer(memberOf(ctx), id, allow, await progressOf(ctx, stream), {
            ...host,
            mode: await modeNow(),
          })
          .catch(over(failed, why(AnswerApproval))),
      ),
    );
    await ctx.get(Transcripts).append(user, events);
    return { events };
  }),
  command(StopTurn, async (ctx, { thread }) => {
    if (!ctx.caller) return { stopped: false };
    const stopped = await stopTurn(ctx, { user: whose(ctx), thread }, async () => {
      const { agents } = await agentsOf(ctx);
      return agents ? agents.stop(memberOf(ctx), thread) : false;
    });
    return { stopped };
  }),
  command(AskUser, async (ctx, { title, question, fields }) => {
    const names = fields?.length ? fields : ["answer"];
    // in band when the caller answers that way (an MCP client's input request, #921)
    if (ctx.ask) {
      const answer = await ctx.ask({ title, message: question, fields: names });
      if (!answer.accepted) return { cancelled: true as const };
      return { answers: answersOf(names, answer.values) };
    }
    const user = whose(ctx);
    const label = await ctx.t("ask.answer", "Answer");
    const answer = await ctx
      .get(Workbench)
      .ask({
        // asked in a member's turn: theirs alone to see and answer (#328)
        ...(user ? { answeredBy: user } : {}),
        interrupts: true,
        title,
        message: question,
        inputs: names.map((name) => ({ name, label: name === "answer" ? label : name })),
        choices: [
          { id: "ok", label, variant: "primary" },
          { id: "cancel", label: await ctx.t("ask.cancel", "Cancel") },
        ],
      })
      .catch((e: { code?: string; message?: string }) =>
        // no page sees the dialog
        e?.code === "unavailable" || String(e?.message).startsWith("unavailable")
          ? fail(AskUser, "unavailable", {})
          : Promise.reject(e),
      );
    if (answer.choice !== "ok") return { cancelled: true as const };
    return { answers: answersOf(names, answer.values) };
  }),
  command(ListConnections, async (ctx, { thread = "" }) => ({
    connections: await connectionsIn(ctx, thread),
  })),
  command(GiveConnections, async (ctx, { thread = "", ids, give }) => {
    await ctx.get(Grants).give(whose(ctx), thread, ids, give);
    return { connections: await connectionsIn(ctx, thread) };
  }),
  command(ListReads, async (ctx, { thread = "", turn }) => {
    const reads = await ctx.get(Reads).reads(whose(ctx), thread, turn);
    const more = reads.length > MAX_READS_TOLD;
    return { reads: more ? reads.slice(1) : reads, ...(more ? { more: true as const } : {}) };
  }),
  // a turn answers it itself
  command(AskConnection, () => fail(AskConnection, "no-conversation", {})),
  command(ChooseCommands, async (ctx, { task }) => {
    const { registry } = ctx.workspace;
    const no = (reason: string) => fail(ChooseCommands, "unavailable", { reason });
    if (!registry.has(Model.id)) no("No model in this application");
    const model = ctx.get(Model);
    if (!(await model.ready()))
      no(
        "No model answers yet: the owner chooses it, and sets its key, in Settings, Agents' model",
      );
    // those the agent has already are no answer
    let commands = registry
      .commandsFor(ctx.caller ? ctx.runtime.principal() : undefined)
      .filter((c) => c.expose.includes("agent") && !GIVEN.includes(c.id));
    if (commands.length > MAX_READ && registry.has(FindCommands.id)) {
      const near = await ctx.runtime.run(FindCommands, {
        query: task.trim().slice(0, 1000),
        limit: MAX_COMMANDS,
      });
      const ids = new Set(near.commands.map((c) => c.id));
      commands = commands.filter((c) => ids.has(c.id));
    }
    commands = commands.slice(0, MAX_READ);
    if (!commands.length) return { commands: [] };
    const { text = "" } = await model
      .step(chooseStep(task.trim(), commands), { caller: whose(ctx), for: ID, use: "fast" })
      .catch((e: unknown) => no(String((e as Error)?.message ?? e)));
    return {
      commands: chosenOf(text, commands).map(({ command, why }) => ({
        command: commandCard(command),
        ...(why ? { why } : {}),
      })),
    };
  }),
  command(GetContext, async (ctx) => {
    const { workspace } = ctx;
    const open = new Set(await ctx.get(Views).list());
    const contexts = workspace.registry
      .match(workspace, AgentContext.id)
      .map((p) => p.create(workspace) as AgentContextApi)
      .filter((c) => open.has(c.view));
    return {
      views: await Promise.all(
        contexts.map(async (c) => ({
          view: c.view,
          description: c.description,
          // read as this call's caller
          content: await c.describe(ctx),
        })),
      ),
    };
  }),
  command(FirstQuestions, async (ctx) => {
    const { workspace } = ctx;
    const lists = await Promise.all(
      workspace.registry
        .match(workspace, Questions.id)
        .map((p) => p.create(workspace) as QuestionsApi)
        // one that fails suggests nothing: the session opens all the same
        .map((q) => q.suggest(ctx).catch(() => [])),
    );
    const questions = interleave(lists, MAX_QUESTIONS);
    ctx.get(Suggested).set(whose(ctx), questions);
    return { questions };
  }),
  command(
    ReadSkill,
    async (ctx, { skill }) =>
      (await readSkill(ctx, skill)) ??
      fail(ReadSkill, "no-skill", {
        skill,
        known: skillsOf(ctx)
          .map(({ name }) => name)
          .join(", "),
      }),
  ),
  command(RunTurn, async (ctx, { text, stream, thread, within, plan }) => {
    const said = text.trim();
    const agents = await ready(ctx, RunTurn);
    // held to some files: every tool, command and file of the turn goes by this token
    const held = within ? withCaller(ctx, ctx.caller && withinFiles(ctx.caller, within)) : ctx;
    const scope = plan ? withCaller(held, held.caller && onlyReading(held.caller)) : held;
    // a thread of the caller's on the harness keeps its history (a chat session's,
    // statewalker/statewalker-root#943); none: the caller's current session
    const { ended, failed, modeNow, ...host } = turnHost(scope, said, thread);
    const events = await ended(
      (await withCommands(ctx))(
        await agents
          .send(
            memberOf(scope),
            said,
            await progressOf(ctx, stream),
            { ...host, mode: await modeNow() },
            ...(thread ? [thread] : []),
          )
          .catch(over(failed, why(RunTurn))),
      ),
    );
    return { events };
  }),
  command(UndoRun, async (ctx, { by, mark, over = [], leave = [] }) => {
    const hook = hookOf(ctx, by) ?? fail(UndoRun, "unknown-run", {});
    const done = await hook.undo?.({
      ...(ctx.caller ? { caller: ctx.caller } : {}),
      mark,
      over,
      leave,
    });
    if (!done) return fail(UndoRun, "nothing-to-undo", {});
    return "since" in done ? done : { undone: { by, ...done.undone } };
  }),
  command(UndoSeries, undoSeries),
  command(ShowRunChange, async (ctx, { by, mark, uri, page }) => {
    const show = await hookOf(ctx, by)?.show?.({
      ...(ctx.caller ? { caller: ctx.caller } : {}),
      mark,
      uri,
      ...(page ? { page } : {}),
    });
    if (!show) return fail(ShowRunChange, "unknown-run", {});
    const opens: CommandToken<object, { surfaceId: string }> = {
      kind: "command",
      id: show.command,
    };
    return ctx.runtime.run(opens, show.args);
  }),
  command(History, async (ctx) => {
    // the member's harness session; none where no agents run
    const { agents } = await agentsOf(ctx);
    if (agents && ctx.caller) {
      const events = await agents.history(memberOf(ctx));
      return { events: (await withCommands(ctx))(events) };
    }
    return { events: [] };
  }),
  command(ClearSession, async (ctx, { confirm = true }) => {
    const user = whose(ctx);
    const { events } = confirm ? await ctx.runtime.run(History, {}) : { events: [] };
    if (
      events.length &&
      !(await confirmed(ctx, {
        title: await ctx.t("clear.title", "Start a new session?"),
        message: await ctx.t(
          "clear.message",
          "What was said in this one is shown no more, and this cannot be undone.",
        ),
        yes: await ctx.t("clear.yes", "Start New Session"),
      }))
    )
      return { events };
    // the next message starts a new harness session; the old one stays there
    await (await agentsOf(ctx)).agents?.clear(user);
    await ctx.get(WaitingCalls).dropCalls(user, "");
    await ctx.get(Drafts).dropDraft(user, "");
    await ctx.get(Reads).dropReads(user, "", true);
    return { events: await ctx.get(Transcripts).clear(user) };
  }),
];
