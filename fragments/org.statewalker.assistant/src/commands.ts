// The assistant's commands, for the Chat view, the menu and the JSON API; ask-user and
// get-context for agents too. Each in one declaration (ADR fragment-declaration-api), its
// adapters reached through `ctx.get`, acting as its caller.

import {
  type CommandScope,
  type Ctx,
  command,
  commandCard,
  fail,
  Views,
} from "@statewalker/core.sdk";
import { FindCommands, MAX_COMMANDS } from "@statewalker/fragment.search/api";
import { type AgentMember, Agents, type AgentsApi, Model } from "@statewalker/system.agents/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  AgentContext,
  type AgentContextApi,
  AnswerApproval,
  Approvals,
  AskUser,
  CHAT_TYPE,
  ChooseCommands,
  ClearSession,
  chatView,
  FirstQuestions,
  GetContext,
  History,
  Questions,
  type QuestionsApi,
  RunTurn,
  Send,
  ShowChat,
  StopTurn,
  Suggested,
  Transcripts,
} from "./api.js";
import { chooseStep, chosenOf, MAX_READ } from "./choose.js";
import { modeOf, progressOf, turnHost, withCommands } from "./session.js";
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
  const { user, level } = scope.runtime.principal({ caller: scope.caller });
  return { user, level, caller: scope.caller };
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
    const events = withCommands(ctx)(
      await agents
        .send(memberOf(ctx), said, progressOf(ctx, stream), {
          ...turnHost(ctx, said),
          mode: await modeOf(ctx),
        })
        .catch(why(Send)),
    );
    // the Chat view's transcript (its view reloads on the change); the session is the harness's
    await ctx.get(Transcripts).append(user, events);
    return { events };
  }),
  command(Approvals, async (ctx) => {
    const { agents } = await agentsOf(ctx);
    if (!agents || !ctx.caller) return { approvals: [] };
    return { approvals: await agents.approvals(memberOf(ctx)) };
  }),
  command(AnswerApproval, async (ctx, { id, allow, stream }) => {
    const agents = await ready(ctx, AnswerApproval);
    const user = whose(ctx);
    const events = withCommands(ctx)(
      await agents
        .answer(memberOf(ctx), id, allow, progressOf(ctx, stream), {
          ...turnHost(ctx, ""),
          mode: await modeOf(ctx),
        })
        .catch(why(AnswerApproval)),
    );
    await ctx.get(Transcripts).append(user, events);
    return { events };
  }),
  command(StopTurn, async (ctx, { thread }) => {
    const { agents } = await agentsOf(ctx);
    if (!agents || !ctx.caller) return { stopped: false };
    return { stopped: await agents.stop(memberOf(ctx), thread) };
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
    const answer = await ctx
      .get(Workbench)
      .ask({
        // asked in a member's turn: theirs alone to see and answer (#328)
        ...(user ? { answeredBy: user } : {}),
        title,
        message: question,
        inputs: names.map((name) => ({ name, label: name === "answer" ? "Answer" : name })),
        choices: [
          { id: "ok", label: "Answer", variant: "primary" },
          { id: "cancel", label: "Cancel" },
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
  command(ChooseCommands, async (ctx, { task }) => {
    const { registry } = ctx.workspace;
    const no = (reason: string) => fail(ChooseCommands, "unavailable", { reason });
    if (!registry.has(Model.id)) no("No model in this application");
    const model = ctx.get(Model);
    if (!(await model.ready())) no("The owner has not chosen a model provider and set its key");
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
      .step(chooseStep(task.trim(), commands), { caller: whose(ctx) })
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
  command(RunTurn, async (ctx, { text, stream, thread }) => {
    const said = text.trim();
    const agents = await ready(ctx, RunTurn);
    // a thread of the caller's on the harness keeps its history (a chat session's,
    // statewalker/statewalker-root#943); none: the caller's current session
    const events = withCommands(ctx)(
      await agents
        .send(
          memberOf(ctx),
          said,
          progressOf(ctx, stream),
          { ...turnHost(ctx, said, thread), mode: await modeOf(ctx) },
          ...(thread ? [thread] : []),
        )
        .catch(why(RunTurn)),
    );
    return { events };
  }),
  command(History, async (ctx) => {
    // the member's harness session; none where no agents run
    const { agents } = await agentsOf(ctx);
    if (agents && ctx.caller) {
      const events = await agents.history(memberOf(ctx));
      return { events: withCommands(ctx)(events) };
    }
    return { events: [] };
  }),
  command(
    ClearSession,
    async (ctx) => {
      const user = whose(ctx);
      // the next message starts a new harness session; the old one stays there
      await (await agentsOf(ctx)).agents?.clear(user);
      return { events: await ctx.get(Transcripts).clear(user) };
    },
    { menu: { menu: "file", group: "new", order: 4 } },
  ),
  command(
    ShowChat,
    async (ctx) => {
      const user = whose(ctx);
      // asked here, as the caller: a view loads as the runtime, which sees every file
      const { questions } = await ctx.runtime.run(FirstQuestions, {});
      const views = ctx.get(Views);
      const id = chatView(user);
      const open = (await views.list()).includes(id);
      const surfaceId = await views.open({ id, type: CHAT_TYPE, params: { user, questions } });
      // open already: it takes the new questions. Not awaited: a view reloads after the action it
      // runs, and `send` runs for a whole turn
      if (open) void views.reload(surfaceId);
      return { surfaceId };
    },
    { menu: { menu: "view", group: "assistant", icon: "book-open" } },
  ),
];
