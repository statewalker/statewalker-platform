// The assistant fragment's public contract (statewalker/statewalker-root#847, A3): an agent session
// per member of the runtime (statewalker-platform#324) on statewalker-ai's harness, through
// system.agents (statewalker/statewalker-root#940-#945), its tools the commands exposed to agents,
// its calls under the user's policy. Only ask-user, get-context and choose-commands are exposed to
// agents: no agent drives a session. In the fragment declaration API (ADR fragment-declaration-api,
// statewalker/statewalker-root#1012): its commands with their title, input, output and errors
// (written in core.sdk's schema API, plain JSON Schema as they are), its adapters, its typed
// change and its view. Every key is `<id>/<local>`, built by `declare(ID)` from the id written
// once.

import type { AdapterToken } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.assistant";
const { command, adapter, change } = declare(ID);

const ToolSchema = s.object(
  {
    id: s.optional(s.string({ description: "The call's id, the same on its answer" })),
    approval: s.optional(
      s.string({ description: "The approval it waited on: its answer names it, not the id" }),
    ),
    name: s.optional(s.string({ description: "The tool's name" })),
    command: s.optional(s.string({ description: "The command it runs, when it is one" })),
    title: s.optional(s.string({ description: "The command's title" })),
    ok: s.optional(s.boolean({ description: "On the answer: whether the call did not fail" })),
  },
  { description: "The tool's call it is, or whose answer it is" },
);

const Uri = (description: string) => s.string({ description });
const By = s.string({ description: "The fragment that kept what the turn changed" });
const Mark = s.string({ description: "What that fragment knows the changes by" });
const RunChangesSchema = s.object(
  {
    by: By,
    mark: Mark,
    count: s.integer({ minimum: 1, description: "How many files" }),
    files: s.array(Uri("A file's URI"), { description: "The first of them" }),
    undone: s.optional(
      s.literal(true, { description: "They were put back: undoing makes the changes again" }),
    ),
  },
  { description: "The files a turn changed, on its last event: `undo-run` puts them back" },
);
/** The files that a turn changed, as the fragment `by` can put them back (`UndoRun`). */
export type RunChanges = Infer<typeof RunChangesSchema>;
/** The most files a turn's event says were read. */
export const MAX_READ = 100;
/** `uris`, or the storages they are in where they are too many. */
export function fewOf(uris: Iterable<string>): string[] {
  const all = [...new Set(uris)];
  if (all.length <= MAX_READ) return all;
  return [...new Set(all.map((uri) => uri.replace(/^(resource:\/\/[^/]+).*$/s, "$1")))];
}
/** The most files a turn's changes name. */
export const MAX_RUN_FILES = 50;

export const EventSchema = s.object({
  role: s.enum(["user", "agent", "tool"], { description: "Who: the user, the agent, a tool" }),
  text: s.string({ description: "What was said, or the tool's call" }),
  at: s.number({ description: "When (ms)" }),
  tool: s.optional(ToolSchema),
  changes: s.optional(RunChangesSchema),
  read: s.optional(
    s.array(Uri("A file's URI, or the storage's of many"), {
      description:
        "On a turn's last event: the files its agent opened with its own tools and the shell",
    }),
  ),
  used: s.optional(
    s.object(
      { turn: s.number(), count: s.integer() },
      {
        description:
          "On a turn's last event: how much its agent read, and the turn that `reads` tells it by",
      },
    ),
  ),
  anew: s.optional(
    s.literal(true, { description: "The agent knew nothing then of what was said before" }),
  ),
  plan: s.optional(
    s.literal(true, { description: "The answer of a turn that only planned (`plan` of `turn`)" }),
  ),
});
/** One step of the session: what the user said, what the agent answered, a tool's call or its
 * answer. */
export type SessionEvent = Infer<typeof EventSchema>;

/** One thing a session shows: what was said, or a tool's call with its answer, once it has one. */
export interface SessionStep {
  event: SessionEvent;
  /** A call's own name in its session. */
  call?: string;
  answer?: SessionEvent;
}

/** A session's events with each tool's answer put with its call: by the call's id, or by the approval
 * it waited on. An answer whose call is not there stands by itself. */
export function stepsOf(events: readonly SessionEvent[]): SessionStep[] {
  const steps: SessionStep[] = [];
  for (const event of events) {
    const { tool } = event;
    if (tool?.ok === undefined) {
      const call = tool && `call:${event.at}:${tool.id ?? steps.length}`;
      steps.push({ event, ...(call ? { call } : {}) });
      continue;
    }
    const open = steps.filter((step) => step.call && !step.answer);
    const waiting = open.filter((step) => step.event.tool?.approval !== undefined);
    // the same call made twice waits on one approval; one that waited on a second approval has the
    // first one's name, and is known when no other call waits
    const same = waiting.filter((step) => step.event.tool?.approval === tool.approval);
    const asked =
      tool.id !== undefined
        ? open.filter((step) => step.event.tool?.id === tool.id).slice(-1)
        : tool.approval === undefined
          ? []
          : same.length || waiting.length > 1
            ? same
            : waiting;
    for (const step of asked) step.answer = event;
    if (!asked.length) steps.push({ event });
  }
  return steps;
}

/** The arguments of a tool's call: the JSON after its name. */
export function argsOf({ text }: SessionEvent): unknown {
  try {
    return JSON.parse(text.slice(text.indexOf(" ") + 1));
  } catch {
    return undefined;
  }
}

const ANSWERED = "answered: ";
/** What the command a step ran answered; undefined for a tool that is no command, or that failed or
 * has not answered. */
export function answerOf({ event, answer }: SessionStep): unknown {
  if (!event.tool?.command || !answer?.tool?.ok || !answer.text.startsWith(ANSWERED))
    return undefined;
  try {
    return JSON.parse(answer.text.slice(ANSWERED.length));
  } catch {
    return undefined;
  }
}

/** Whether a step did not run because the person said no, rather than failed: in the words of the
 * harness, or of the assistant's gate (`session.ts`). */
export const denied = ({ answer }: SessionStep): boolean =>
  answer?.tool?.ok === false &&
  /^failed: [^\n]*(?:denied by the user\b|\bThe person denied\b)/.test(answer.text);

/** How the answer to a call under Review begins: it did not run. */
export const WAITS = "Waits for review:";
/** Whether a step's call was kept for its person's review rather than run. */
export const waits = ({ event, answer }: SessionStep): boolean =>
  !!event.tool?.command && !!answer?.text.startsWith(`${ANSWERED}${WAITS}`);

/** What the policy says for a command's access level. `review`: the call is kept in its member's list
 * (`WaitingCalls`) and the agent goes on; it runs once they accept it. Not for reads. */
export type Decision = "allow" | "review" | "ask" | "block";

const Events = s.object({
  events: s.array(EventSchema, { description: "The session's events" }),
});
const Said = s.string({ pattern: /\S/, description: "What the user says (not empty)" });
const Stream = s.optional(
  s.string({ description: "A key of TurnStreams the turn's progress goes to" }),
);
/** Where no agents run (plain Node, no model chosen): why, as the agents say. */
const Unavailable = s.object({ reason: s.string() }, { description: "{reason}" });

// a record of schemas is a strict object: `{ text: Said }` takes `text` and nothing else

/** Sends the user's text to the caller's session's model and runs its turn: the events it added.
 * `stream`: a key of `TurnStreams` the turn's progress goes to while it runs. */
export const Send = command("send", {
  title: "Send to the Assistant",
  categories: ["Assistant"],
  tags: ["assistant.run"],
  input: { text: Said, stream: Stream },
  output: Events,
  errors: { unavailable: Unavailable },
});
/** The caller's session's events, oldest first. */
export const History = command("history", {
  title: "Session",
  categories: ["Assistant"],
  tags: ["assistant.read"],
  access: "read",
  input: {},
  output: Events,
});
/** The approvals the caller's agent waits on (statewalker/statewalker-root#941): a call their
 * policy asks about, or a file change the harness asks about, kept while the runtime sleeps. */
export const Approvals = command("approvals", {
  title: "Waiting Approvals",
  categories: ["Assistant"],
  tags: ["assistant.read"],
  access: "read",
  input: {},
  output: s.object({
    approvals: s.array(
      s.object({
        id: s.string(),
        reason: s.string(),
        action: s.optional(s.object({ method: s.string(), path: s.optional(s.string()) })),
      }),
      { description: "The approvals waiting" },
    ),
  }),
});
/** Answers one of the caller's approvals: allowed, the call runs once and the turn goes on; the
 * events the turn adds. */
export const AnswerApproval = command("answer-approval", {
  title: "Answer an Approval",
  categories: ["Assistant"],
  tags: ["assistant.write"],
  access: "read",
  input: {
    id: s.string({ description: "The approval's id (from approvals)" }),
    allow: s.boolean({ description: "Whether the call runs" }),
    stream: Stream,
  },
  output: Events,
  errors: { unavailable: Unavailable },
});
const WaitingCallSchema = s.object({
  id: s.string(),
  command: s.string({ description: "The command it runs" }),
  title: s.string({ description: "What the command is called" }),
  about: s.string({ description: "Its arguments, a line each" }),
  changes: s.optional(s.string({ description: "What it would change, when the command tells" })),
  at: s.number({ description: "When the agent made it (ms)" }),
  failed: s.optional(
    s.string({
      description:
        'Accepted already, it failed: why ("": it was started, and has not answered). Accepted again, it runs again',
    }),
  ),
});
/** A call that waits for its member's review, as they are shown it. */
export type WaitingCall = Infer<typeof WaitingCallSchema>;
const Thread = s.string({ description: 'The conversation, as `turn` names it ("": of none)' });
const WaitingFileSchema = s.object({
  thread: Thread,
  uri: Uri("The file, or an empty folder"),
  change: s.enum(["new", "changed", "deleted"]),
  at: s.number({ description: "When it was changed last (ms)" }),
  folder: s.optional(s.literal(true)),
  failed: s.optional(s.string({ description: "Accepted already, it was not written: why" })),
});
/** A file that the agent changed in its draft (statewalker/statewalker-root#1243), as it is shown. */
export type WaitingFile = Infer<typeof WaitingFileSchema>;
/** The calls of the caller's agent that wait for their review (statewalker/statewalker-root#1241),
 * oldest first. Not exposed: an agent neither reads nor decides them. */
export const ListWaiting = command("waiting-calls", {
  title: "Changes Waiting for Review",
  categories: ["Assistant"],
  tags: ["assistant.read"],
  access: "read",
  input: {
    thread: s.optional(
      s.string({
        description: 'Those of this conversation alone, as `turn` names it ("": of none)',
      }),
    ),
  },
  output: s.object({
    calls: s.array(WaitingCallSchema),
    files: s.array(WaitingFileSchema, { description: "The files its agent changed in its draft" }),
  }),
});
/** Accepts or discards calls and files that wait. Accepted files are written first, as the caller's
 * agent; when somebody changed one since, nothing is done and it is named, unless it is among
 * `over`. The accepted calls run in the order the agent made them, as the
 * caller's agent, held to the files its turn was held to, under the policy and the rights of now.
 * One that fails, or would change something else than what was shown, stays in the list with why, and
 * those after it are not run. Not exposed: no agent decides. */
export const DecideCalls = command("decide-calls", {
  title: "Accept or Discard Waiting Changes",
  categories: ["Assistant"],
  tags: ["assistant.write"],
  // each call that runs has the checks of its own command
  access: "read",
  input: {
    ids: s.array(s.string(), { description: "The calls, by their ids" }),
    files: s.optional(
      s.object(
        {
          thread: Thread,
          uris: s.array(Uri("A file that waits")),
          over: s.optional(
            s.array(Uri("A file"), { description: "Written also when changed since" }),
          ),
          shown: s.optional(
            s.number({
              description:
                "The latest `at` of the files that were shown: one the agent changed after it is not written",
            }),
          ),
        },
        { description: "The files, of one conversation" },
      ),
    ),
    accept: s.boolean({ description: "Whether they run; discarded otherwise" }),
  },
  output: s.object({
    decided: s.array(
      s.object({
        id: s.string(),
        state: s.enum(["done", "failed", "discarded"]),
        said: s.optional(s.string({ description: "What it answered, or why it failed" })),
      }),
      { description: "What became of each; the others still wait" },
    ),
    files: s.optional(
      s.array(s.object({ uri: Uri("A file"), failed: s.optional(s.string()) }), {
        description: "The files accepted or discarded; one that failed still waits",
      }),
    ),
    since: s.optional(
      s.array(Uri("A file"), {
        description: "Files somebody changed after the agent did: nothing was done",
      }),
    ),
    changes: s.optional(RunChangesSchema),
  }),
});

/** Opens a file of a draft beside the file as it is now. */
export const ShowWaitingFile = command("show-waiting-file", {
  title: "Show a Change That Waits",
  categories: ["Assistant"],
  tags: ["assistant"],
  access: "read",
  input: {
    thread: Thread,
    uri: Uri("The file"),
    page: s.optional(
      s.string({ description: "The page that asks: the comparison comes to the front there" }),
    ),
  },
  output: s.object({ surfaceId: s.string({ description: "The view's id" }) }),
  errors: {
    "no-comparison": s.object({}, { description: "This application cannot compare files" }),
  },
});

/** Stops the caller's running turn: whether one was running. `thread` names the harness session
 * whose turn it is (as `RunTurn` takes it); none, their own session's. */
export const StopTurn = command("stop", {
  title: "Stop",
  categories: ["Assistant"],
  tags: ["assistant.run"],
  access: "read",
  input: {
    thread: s.optional(s.string({ description: "The caller's harness session whose turn stops" })),
  },
  output: s.object({ stopped: s.boolean({ description: "Whether a turn was running" }) }),
});
/** A new session for the caller: their events go. */
export const ClearSession = command("clear", {
  title: "New Session",
  categories: ["Assistant"],
  tags: ["assistant.write"],
  input: {
    confirm: s.optional(
      s.boolean({ description: "false: without asking whether what was said may go" }),
    ),
  },
  output: Events,
});
/** One turn of a session another fragment keeps (A8: the chat fragment's sessions): the user's
 * text; answers the events the turn adds, the user's first. The tools, the policy, the approvals
 * and the agent plugins are this fragment's, the model the owner's (system.agents), and the calls
 * run as the caller. `thread` names the caller's harness session the turn goes to (one per chat
 * session, statewalker/statewalker-root#943), which keeps its history; none, their current one.
 * `within` holds the turn's agent to these files, by its rights (statewalker/statewalker-platform#388).
 * `plan` has it read and answer with a plan: its token writes nothing (statewalker/statewalker-root#1237).
 * Fails `unavailable`, with why, where no agents run (plain Node, no model chosen). Not exposed:
 * no agent runs turns. */
export const RunTurn = command("turn", {
  title: "Run a Turn",
  categories: ["Assistant"],
  tags: ["assistant.run"],
  input: {
    text: Said,
    stream: Stream,
    thread: s.optional(s.string({ description: "The caller's harness session the turn goes to" })),
    within: s.optional(
      s.array(s.string(), {
        maxItems: 200, // MAX_WITHIN of core.sdk/access
        description:
          "The only files the agent may reach: <project>/<path>, with the masks *, ? and **, a folder for all it holds, ! first to leave some out; all of the caller's when absent",
      }),
    ),
    plan: s.optional(
      s.boolean({ description: "Whether the agent only reads, and answers with a plan" }),
    ),
  },
  output: Events,
  errors: { unavailable: Unavailable },
});

const unknownRun = s.object({}, { description: "What that turn changed is not known any more" });
const nothingToUndo = s.object(
  {},
  {
    description:
      "Nothing was put back: these files are as they were before, or something else stands in their place",
  },
);
/** Puts back the files a turn changed (`changes` of its last event), and no others. A file changed
 * since is not touched before the person says so: with one in neither `over` nor `leave` nothing is
 * done, and `since` names them. `undone` undoes the undo. Not exposed: no agent undoes. */
export const UndoRun = command("undo-run", {
  title: "Undo What a Turn Changed",
  categories: ["Assistant"],
  tags: ["assistant.write"],
  input: {
    by: By,
    mark: Mark,
    over: s.optional(
      s.array(Uri("A file's URI"), { description: "Changed since, to put back all the same" }),
    ),
    leave: s.optional(
      s.array(Uri("A file's URI"), { description: "Changed since, to leave as they are" }),
    ),
  },
  output: s.object({
    since: s.optional(
      s.array(Uri("A file's URI"), { description: "The files changed since: nothing was done" }),
    ),
    undone: s.optional(RunChangesSchema),
  }),
  errors: {
    "unknown-run": unknownRun,
    "nothing-to-undo": nothingToUndo,
  },
});
/** The same for what an outside agent changed in a series of its calls (src/series.ts), from the
 * notice that tells of it: a file that is not as the agent left it, or that its person may have
 * changed too, is asked about. The notice after it undoes the undo. Not exposed: no agent undoes. */
export const UndoSeries = command("undo-series", {
  title: "Undo What an Agent Changed",
  categories: ["Assistant"],
  tags: ["assistant.write"],
  input: { by: By, mark: Mark },
  output: s.object({
    count: s.integer({ minimum: 0, description: "How many files were put back" }),
  }),
  errors: {
    "unknown-run": unknownRun,
    "nothing-to-undo": nothingToUndo,
  },
});
/** Opens what a turn changed in one of its files: before it and after it, side by side. */
export const ShowRunChange = command("show-run-change", {
  title: "Show What a Turn Changed",
  categories: ["Assistant"],
  tags: ["assistant"],
  access: "read",
  input: {
    by: By,
    mark: Mark,
    uri: Uri("The file"),
    page: s.optional(
      s.string({ description: "The page that asks: the comparison comes to the front there" }),
    ),
  },
  output: s.object({ surfaceId: s.string({ description: "The view's id" }) }),
  errors: { "unknown-run": unknownRun },
});

/** A running turn's progress (statewalker/statewalker-root#908): a view action that runs `Send`
 * or `RunTurn` with `stream: key` listens to `key` as its member and gets the turn's events so
 * far each time they grow (the user's, then the agent's text as it comes, then each tool call),
 * until the turn ends. In the runtime only, never on the wire. A turn reaches only the listeners
 * of its own member: a key another member names (the key is a random id, and even if learned)
 * takes nothing to them, and `has` says nothing of their turns. */
export interface TurnStreamsApi {
  /** Calls `listener` with `user`'s turn's events so far; returns the function that stops it. */
  listen(key: string, user: string, listener: (events: SessionEvent[]) => void): () => void;
  /** The turn's side, as its member `user`: tells `key`'s listeners of that member. */
  publish(key: string, user: string, events: SessionEvent[]): void;
  /** Whether `user` listens to `key` (a turn with no listener does not type its answer out). */
  has(key: string, user: string): boolean;
}
export const TurnStreams = adapter<TurnStreamsApi>("turn-streams");

/** The default: listeners by key, in the runtime. */
export function turnStreams(): TurnStreamsApi {
  /** By key and member: each listener hears only its own member's turns. */
  const listeners = new Map<string, Set<(events: SessionEvent[]) => void>>();
  const slot = (key: string, user: string) => JSON.stringify([key, user]);
  return {
    listen(key, user, listener) {
      const at = slot(key, user);
      const set = listeners.get(at) ?? new Set();
      set.add(listener);
      listeners.set(at, set);
      return () => {
        set.delete(listener);
        if (!set.size) listeners.delete(at);
      };
    },
    publish(key, user, events) {
      for (const listener of [...(listeners.get(slot(key, user)) ?? [])])
        listener(events.map((e) => ({ ...e })));
    },
    has: (key, user) => !!listeners.get(slot(key, user))?.size,
  };
}

/** A new stream key: a random id, so nobody guesses another's. */
export const streamKey = (): string => crypto.randomUUID();

/** How often a streamed turn is published at most (ADR surface-data-and-editor-races, 5). */
export const STREAM_MS = 100;

/** Throttles a view action's `flush`: `push()` publishes now when the last one is `ms` old, else
 * once that much has passed; `stop()` drops what is pending (the action's end writes it). */
export function throttled(flush: () => Promise<void>, ms = STREAM_MS) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const now = () => {
    timer = undefined;
    last = Date.now();
    void flush().catch(() => {});
  };
  return {
    push() {
      if (timer) return;
      const wait = last + ms - Date.now();
      if (wait <= 0) now();
      else timer = setTimeout(now, wait);
    },
    stop() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
/** What was said in each member's own session (`Send`), kept by the server part (`user`; "" the
 * runtime's own) until a chat takes it over: the only part of the runtime half that knows the server part. It acts as its caller. */
export interface TranscriptsApi {
  events(user: string): Promise<SessionEvent[]>;
  /** Appends a turn's events; the transcript then. */
  append(user: string, events: SessionEvent[]): Promise<SessionEvent[]>;
  /** Empties it; none. */
  clear(user: string): Promise<SessionEvent[]>;
  /** Drops the events `taken`, kept elsewhere now; those left. */
  drop(user: string, taken: SessionEvent[]): Promise<SessionEvent[]>;
}
export const Transcripts = adapter<TranscriptsApi>("transcripts");

/** A member's transcript changed (`user`): whatever shows it reads again. */
export const TranscriptChanged = change<{ user: string }>("transcript-changed");

/** A call kept for review, as the server part keeps it. */
export interface KeptCall {
  id: string;
  /** The conversation it was made in, as `RunTurn` names it; "": the member's own session. */
  thread: string;
  command: string;
  /** Its arguments, as JSON. */
  args: string;
  /** The files its turn's agent was held to (core.sdk's `agentOf`): the call is, when it runs. */
  within: string[][];
  /** What it would change, as it was last shown (`CallPreview`). */
  changes?: string;
  at: number;
  state: "waiting" | "failed" | "done" | "discarded";
  /** What it answered, or why it failed; "" for one that was started and has not answered. */
  said?: string;
}
/** The most calls that wait for one member. */
export const MAX_WAITING = 100;
/** The longest arguments, or changes, of a call that waits (characters). */
export const MAX_CALL = 200_000;
/** Each member's calls that wait for their review, and what became of those decided, until their
 * agent was told. In the fragment's instance, so they survive the runtime's sleep. */
export interface WaitingCallsApi {
  /** Keeps a call; false when too many wait already. */
  keep(user: string, call: Omit<KeptCall, "id" | "state" | "said">): Promise<boolean>;
  /** The member's calls, oldest first, of one conversation when `thread` says which. */
  calls(user: string, thread?: string): Promise<KeptCall[]>;
  /** Marks a call as started and answers it: null when it no longer waits. Until `settle` it counts
   * as failed, so one that a crash interrupts is never taken for done, nor lost. */
  take(user: string, id: string): Promise<KeptCall | null>;
  /** What became of a call: `waiting`, with what it would change now, to be looked at again. */
  settle(
    user: string,
    id: string,
    became: Pick<KeptCall, "state" | "said" | "changes">,
  ): Promise<void>;
  /** Forgets decided calls: their agent was told. */
  forget(user: string, ids: string[]): Promise<void>;
  /** Forgets every call of a conversation, which is gone, and the connections it was given. */
  dropCalls(user: string, thread: string): Promise<void>;
}
export const WaitingCalls = adapter<WaitingCallsApi>("waiting-calls");
/** One change of a conversation's draft, as the server part keeps it. */
export interface DraftEntry {
  thread: string;
  /** Where, as the agent names it: `/<storage>/<path>`. */
  path: string;
  uri: string;
  kind: "file" | "folder" | "gone";
  /** Its bytes, of a file. */
  size: number;
  at: number;
  /** Which version it was made from, by its bytes; "": there was none; "folder": a folder. */
  base: string;
  /** The files its turn's agent was held to. */
  within: string[][];
  /** Decided ones are kept, without their bytes, until their agent was told. */
  state: "waiting" | "accepted" | "discarded";
  /** Why it was not written when it was accepted. */
  failed?: string;
}
/** Whether a path is in a folder. */
export const underPath = (path: string, folder: string): boolean =>
  folder === "/" ? path !== "/" : path.startsWith(`${folder}/`);
/** Whether an entry is a folder made or removed, no file (one may stand where a folder was). */
export const isFolderEntry = ({ kind, base }: Pick<DraftEntry, "kind" | "base">): boolean =>
  kind === "folder" || (kind === "gone" && base === "folder");
/** The files among `entries` that wait, as their member is shown them. A folder is named only when
 * nothing in it is. */
export function waitingFiles(entries: readonly DraftEntry[]): WaitingFile[] {
  const waiting = entries.filter(({ state }) => state === "waiting");
  return waiting.flatMap(({ thread, path, uri, kind, base, at, failed }) => {
    const folder = isFolderEntry({ kind, base });
    if (folder && waiting.some((o) => underPath(o.path, path))) return [];
    return [
      {
        thread,
        uri,
        change: kind === "gone" ? "deleted" : base && base !== "folder" ? "changed" : "new",
        at,
        ...(folder ? { folder: true as const } : {}),
        ...(failed ? { failed } : {}),
      },
    ];
  });
}
/** The most that waits in one conversation's draft: bytes, and entries. */
export const MAX_DRAFT = 20_000_000;
export const MAX_DRAFT_ENTRIES = 1000;
/** The largest file in a draft (bytes). */
export const MAX_DRAFT_FILE = 5_000_000;
/** A change that was accepted or discarded: what the member is reminded of. */
export interface DecidedChange {
  thread: string;
  /** The command of a call; none: a file. */
  command?: string;
  /** The file's address, or the call's arguments, the first of them. */
  about: string;
  accepted: boolean;
  /** When it was decided. */
  at: number;
}
/** The decided changes kept for each member, the latest. */
export const MAX_DECIDED = 50;
/** Each member's drafts, by conversation (`thread`). In the fragment's instance, so they survive
 * the runtime's sleep. */
export interface DraftsApi {
  /** What the member decided lately, of files and of calls, in all conversations: the latest first. */
  lately(user: string): Promise<DecidedChange[]>;
  /** The entries of one conversation, or of all; without their bytes. */
  entries(user: string, thread?: string): Promise<DraftEntry[]>;
  /** A file's bytes; with `at`, only those kept then: none when the agent changed it since. */
  content(user: string, thread: string, path: string, at?: number): Promise<Uint8Array | null>;
  /** Keeps an entry in place of the one at its path; false when the draft would be too large. */
  put(user: string, entry: DraftEntry, content?: Uint8Array): Promise<boolean>;
  /** Forgets entries: nothing waits there any more. */
  undraft(user: string, thread: string, paths: string[]): Promise<void>;
  /** What became of entries: the bytes of those accepted or discarded go. One written again since
   * (`at`) still waits. */
  decide(
    user: string,
    thread: string,
    entries: Pick<DraftEntry, "path" | "at" | "state" | "failed">[],
  ): Promise<void>;
  /** Forgets decided entries: their agent was told. */
  told(user: string, thread: string, paths: string[]): Promise<void>;
  /** Forgets a conversation's whole draft. */
  dropDraft(user: string, thread: string): Promise<void>;
}
export const Drafts = adapter<DraftsApi>("drafts");

/** The calls that wait for a member (`user`) changed: whatever shows them reads again. */
export const WaitingChanged = change<{ user: string }>("waiting-changed");

/** A call's arguments as a person reads them, a line each. The further lines of a value are indented:
 * no value looks like another argument, nor like the changes a preview tells. */
export const linesOf = (args: unknown): string =>
  Object.entries((args ?? {}) as object)
    .filter(([, v]) => v !== undefined)
    .map(([name, v]) =>
      `${name}: ${typeof v === "string" ? v : JSON.stringify(v)}`.replace(
        /\r\n|[\n\v\f\r\u0085\u2028\u2029]/g,
        "\n    ",
      ),
    )
    .join("\n");

/** The calls among `kept` that wait, as their member is shown them; `titleOf` names a command. */
export const waitingOf = (
  kept: readonly KeptCall[],
  titleOf: (command: string) => string | undefined,
): WaitingCall[] =>
  kept
    .filter((c) => c.state === "waiting" || c.state === "failed")
    .map(({ id, command, args, changes, at, state, said }) => ({
      id,
      command,
      title: titleOf(command) ?? command,
      about: linesOf(JSON.parse(args)),
      ...(changes === undefined ? {} : { changes }),
      at,
      ...(state === "failed" ? { failed: said ?? "" } : {}),
    }));

/** An agent's question to the user, as a dialog form (A4): `fields` names its inputs, else one,
 * `answer`. Answers `{ answers }`, or `{ cancelled: true }`; with no page to ask, it fails
 * `unavailable`. Exposed to agents as a read: it only asks. */
export const AskUser = command("ask-user", {
  title: "Ask the User",
  description:
    "Asks the person a question in a dialog and waits for the answer. Use it when a choice is theirs or something needed is missing.",
  categories: ["Assistant"],
  tags: ["assistant.read"],
  keywords: ["question", "dialog", "form", "confirm", "input"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    title: s.string({ description: "The dialog's title" }),
    question: s.string({ description: "What to ask" }),
    fields: s.optional(s.array(s.string(), { description: "The answers' names" })),
  },
  // an object (one of the two properties), so MCP's structuredContent is the answer itself
  output: s.object({
    answers: s.optional(s.record(s.string(), { description: "The answers, by name" })),
    cancelled: s.optional(s.literal(true, { description: "The user declined" })),
  }),
  errors: {
    unavailable: s.object({}, { description: "No page to ask the user" }),
  },
});

const Conversation = s.optional(
  s.string({
    description: "The conversation, as `turn` names it; the caller's own session if none",
  }),
);
const ConnectionsSchema = s.object({
  connections: s.array(
    s.object({
      id: s.string(),
      title: s.string({ description: "What it is called" }),
      about: s.string({ description: "What it reaches" }),
      given: s.boolean({ description: "Whether the conversation has it" }),
    }),
  ),
});
/** A connection to an outside service, and whether a conversation was given it. */
export type GivenConnection = Infer<typeof ConnectionsSchema>["connections"][number];
/** The ways to outside services there are for the caller, and which of them a conversation has. */
export const ListConnections = command("connections", {
  title: "Connections of a Conversation",
  categories: ["Assistant"],
  tags: ["assistant.read"],
  access: "read",
  input: { thread: Conversation },
  output: ConnectionsSchema,
});
/** Gives a conversation connections, or takes them back. Not exposed: an agent asks for one. */
export const GiveConnections = command("give-connections", {
  title: "Give a Conversation Connections",
  categories: ["Assistant"],
  tags: ["assistant.manage"],
  input: {
    thread: Conversation,
    ids: s.array(s.string(), { maxItems: 100, description: "The connections" }),
    give: s.boolean({ description: "false: takes them back" }),
  },
  output: ConnectionsSchema,
});
const ReadSchema = s.object({
  at: s.number({ description: "When (ms)" }),
  turn: s.number({ description: "The turn, as its last event's `used` says; 0: one not ended" }),
  title: s.string({ description: "A file's path, or what was asked of a service" }),
  uri: s.optional(Uri("The file")),
  by: s.optional(s.string({ description: "The connection that gave it" })),
  about: s.optional(s.string({ description: "What was asked for, in short" })),
  items: s.optional(
    s.array(
      s.object({ title: s.string(), link: s.optional(s.string({ description: "Its web page" })) }),
      { description: "What the answer held: issues, pages, messages" },
    ),
  ),
  wrote: s.optional(s.literal(true, { description: "The call may have changed something" })),
});
/** One thing that an agent read: a file, or an answer of an outside service. */
export type KeptRead = Infer<typeof ReadSchema>;
/** The most of them told at once, the newest. */
export const MAX_READS_TOLD = 500;
/** What the agent read in a conversation, or for one answer of it. */
export const ListReads = command("reads", {
  title: "What the Agent Read",
  categories: ["Assistant"],
  tags: ["assistant.read"],
  access: "read",
  input: {
    thread: Conversation,
    turn: s.optional(s.number({ description: "One turn's alone" })),
  },
  output: s.object({
    reads: s.array(ReadSchema, { description: "Oldest first" }),
    more: s.optional(s.literal(true, { description: "There were older ones" })),
  }),
});
/** What was read in each member's conversations. In the fragment's instance, so it lasts as long as
 * the conversation does. */
export interface ReadsApi {
  /** Writes down what a turn that runs read; `key` tells the same thing read twice. */
  noteReads(
    user: string,
    thread: string,
    reads: (Omit<KeptRead, "turn"> & { key: string })[],
  ): Promise<void>;
  /** Gives what was read since the last turn ended to `turn`; how much it is. */
  settleReads(user: string, thread: string, turn: number): Promise<number>;
  /** The newest, oldest first: one more than `MAX_READS_TOLD` at most. */
  reads(user: string, thread: string, turn?: number): Promise<KeptRead[]>;
  /** Forgets them: a day later, unless they come back (`keepReads`), or at once, `forGood`. */
  dropReads(user: string, thread: string, forGood: boolean): Promise<void>;
  keepReads(user: string, thread: string): Promise<void>;
}
export const Reads = adapter<ReadsApi>("kept-reads");
/** A restricted source a conversation read from: a connection by its id, or a folder by its path. */
export interface RestrictedSource {
  id: string;
  title: string;
}
/** Which conversations have read restricted data. Nothing takes the mark off one: it goes with the
 * conversation (`ReadsApi.dropReads`). */
export interface RestrictedApi {
  /** The restricted sources it read from. */
  restrictedBy(user: string, thread: string): Promise<RestrictedSource[]>;
  restrict(user: string, thread: string, by: RestrictedSource): Promise<void>;
}
export const Restricted = adapter<RestrictedApi>("restricted");
/** An agent's question for a connection it was not given. Answered in its turn, which knows its
 * conversation (src/outside.ts): an outside client's agent has none. */
export const AskConnection = command("ask-connection", {
  title: "Ask for a Connection",
  description:
    "Asks the person to give this conversation a connection to an outside service, and waits for the answer. Use it before a command of a connection you were not given, and only when the request needs it.",
  categories: ["Assistant"],
  tags: ["assistant.read"],
  keywords: ["service", "access", "permission", "outside", "connect"],
  access: "read",
  expose: ["agent"],
  input: {
    connection: s.string({ description: "Its id, as you were told" }),
    why: s.string({
      minLength: 1,
      maxLength: 500,
      description: "What you need it for, in a sentence the person reads",
    }),
  },
  output: s.object({ given: s.boolean() }),
  errors: { "no-conversation": s.object({}, { description: "No conversation to give it to" }) },
});

/** A command as whoever is to call it gets it (core.sdk's `commandCard`). Written here, not taken from
 * org.statewalker.search's api: the two packages may build at the same time (a cycle of
 * devDependencies joins them), and a type of the other's would then be missing from this one's. */
const CommandCardSchema = s.object({
  id: s.string(),
  title: s.optional(s.string()),
  description: s.optional(s.string()),
  categories: s.optional(s.array(s.string())),
  tags: s.optional(s.array(s.string())),
  access: s.enum(["read", "write", "admin"], {
    description: "What it does: reads, writes, or administers",
  }),
  input: s.optional(s.unknown({ description: "The JSON Schema of its arguments" })),
});

/** Has a helper choose the commands for a task: one request of the owner's model, apart from the
 * session, that reads what every command does. Only among those the caller may ask for; it runs none.
 * Fails `unavailable`, with why, where there is no model. */
export const ChooseCommands = command("choose-commands", {
  title: "Choose Commands for a Task",
  description:
    "Has a helper read what every command of this application does, and name those a task needs, in order, with their arguments. Use it when a request is broad or takes several steps.",
  categories: ["Assistant"],
  tags: ["commands.read"],
  keywords: ["tools", "plan", "steps", "select"],
  access: "read",
  expose: ["agent"],
  input: {
    task: s.string({
      pattern: /\S/,
      maxLength: 8000,
      description: "What is to be done, in full: the user's request and what is known already",
    }),
  },
  output: s.object({
    commands: s.array(s.object({ command: CommandCardSchema, why: s.optional(s.string()) }), {
      description: "Those that fit, in the order to run them; none when nothing fits",
    }),
  }),
  errors: { unavailable: Unavailable },
});

/** What an agent context's `describe` runs with: the get-context call's context (core.sdk's
 * `Ctx`), whose adapters act as its caller. */
export interface AgentContextScope {
  get<T>(token: AdapterToken<T>): T;
}

/** What a view tells an agent that asks (A7): a fragment provides one per view it describes, on
 * the workspace; `describe` gives what it shows now, read as the asking call's caller. */
export interface AgentContextApi {
  view: string;
  description: string;
  describe(ctx: AgentContextScope): Promise<unknown>;
}
export const AgentContext = adapter<AgentContextApi>("context");

/** What the open views describe (A7): an agent's read. */
export const GetContext = command("get-context", {
  title: "What the Views Show",
  description: "Tells what the open views show the person now, such as the document they look at.",
  categories: ["Assistant"],
  tags: ["assistant.read"],
  keywords: ["screen", "open", "current", "view", "looking"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({
    views: s.array(s.object({ view: s.string(), description: s.string(), content: s.unknown() }), {
      description: "Each open view an agent may read: its id, what it is, what it shows",
    }),
  }),
});

/** First questions for a session nobody has written in yet: a fragment provides one on the
 * workspace, over what it holds (the wiki's documents, the todos). `suggest` reads as the caller,
 * so it never names what they may not see, and answers in the interface language, the most telling
 * first; nothing when it has nothing to ask about. */
export interface QuestionsApi {
  suggest(ctx: AgentContextScope): Promise<string[]>;
}
export const Questions = adapter<QuestionsApi>("questions");

/** The questions last suggested to each member, for their views: an open view keeps the params it
 * was opened with, so what is suggested when it is shown again reaches it here. In the runtime
 * only; after its sleep a view has those of its params. */
export interface SuggestedApi {
  of(user: string): string[] | undefined;
  set(user: string, questions: string[]): void;
}
export const Suggested = adapter<SuggestedApi>("suggested");

/** The default: by member, in the runtime. */
export function suggested(): SuggestedApi {
  const questions = new Map<string, string[]>();
  return { of: (user) => questions.get(user), set: (user, own) => void questions.set(user, own) };
}

/** The first questions the fragments suggest to the caller, at most four. */
export const FirstQuestions = command("first-questions", {
  title: "First Questions",
  categories: ["Assistant"],
  tags: ["assistant.read"],
  access: "read",
  input: {},
  output: s.object({
    questions: s.array(s.string(), { description: "Each a message the user can send as it is" }),
  }),
});

/** The tag of a command that an agent never runs unasked, though the policy lets it write: what goes
 * on by itself afterwards, a schedule say. The owner's own choice for that command wins. */
export const ASK_FIRST = "agents.ask-first";

/** The calls of `ASK_FIRST` commands that the policy let through (their person allowed them, or chose
 * that they run unasked). A command that opens something to agents for such a call alone takes it
 * here: an agent's call that came another way, the JSON API say, finds none. */
export interface AllowedCallsApi {
  /** Whether `user`'s agent may run `command` with `args` now; true once for each call allowed. */
  take(command: string, args: unknown, user: string): boolean;
}
export const AllowedCalls = adapter<AllowedCallsApi>("allowed-calls");

/** What an agent reads before a kind of work, and only then: it is told the name and the
 * description of each at every turn, and reads the text with `ReadSkill`. */
export interface AgentSkill {
  /** Lower-case words joined by "-"; one of a name in an application. */
  name: string;
  /** One line: what it is for, and when to use it. */
  description: string;
  /** Markdown. */
  text: string;
}

/** The longest text of a skill, in letters: a longer one is read as the file it is. */
export const MAX_SKILL = 50_000;

/** Reads a skill: one a fragment gives (`AgentPluginApi.skills`), or one of a project's own
 * (`.agents/skills/<name>/SKILL.md`), as its caller's agent may read it. */
export const ReadSkill = command("read-skill", {
  title: "Read a Skill",
  description:
    "Reads a skill: how some kind of work is done here. To be read before you begin work that its line fits.",
  categories: ["Assistant"],
  tags: ["commands.read"],
  keywords: ["guide", "how", "instructions", "learn", "procedure"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    skill: s.string({
      description:
        "Its name, as you were told; for a project's own, its file's URI (<project>/.agents/skills/<name>/SKILL.md)",
    }),
  },
  output: s.object({
    skill: s.string({ description: "Its name" }),
    text: s.string({ description: "Markdown" }),
    partial: s.optional(
      s.boolean({ description: "Only its beginning: read the file for the rest" }),
    ),
    files: s.optional(
      s.array(s.string(), { description: "What lies beside it, that its text may name (URIs)" }),
    ),
  }),
  errors: {
    "no-skill": s.object(
      { skill: s.string(), known: s.string() },
      { description: 'No skill "{skill}". There are: {known}' },
    ),
  },
});

/** An agent plugin a fragment carries (A6): instructions every session gets (as a function, those
 * for the turns of `thread`, `RunTurn`'s: none for the others), the ids of the commands those tell it
 * to call (each a tool of its own, even where the agent finds the others: tools.ts), and skills: what
 * it needs for some work only, which costs a line at every turn and not its text. A fragment provides one on the workspace; it joins while the fragment is installed. */
export interface AgentPluginApi {
  name: string;
  instructions?:
    | string
    | ((turn: {
        thread?: string;
        /** Whose turn it is ("": the runtime's own), and their token, to read as them. */
        user: string;
        caller?: string;
      }) => string | undefined | Promise<string | undefined>);
  tools?: string[];
  skills?: AgentSkill[];
}
export const AgentPlugin = adapter<AgentPluginApi>("plugin");

/** An agent's run (statewalker/statewalker-root#858): a turn that calls tools, or a series of calls of
 * an outside agent (`outside`: statewalker-platform#909). Every hook provided
 * on the workspace (its provider's `create` gets the workspace) runs once, in order, before the
 * turn's first tool call, with the turn's text and user (none for the runtime's own turn): the git
 * fragment takes a checkpoint there. A hook that throws stops the turn's calls; the turn says
 * why.
 *
 * What `before` answers, if anything, is called once the turn has ended, or failed (and nothing is
 * told then): it tells the files the turn
 * changed, as far as the turn's `caller` may write them. A hook that tells them has `undo` too, and
 * may have `show`. */
export interface AgentRunHook {
  before(run: {
    text: string;
    user?: string;
    caller?: string;
    /** An outside agent's: what it is called, and the name its token was narrowed to (`asAgent`), none
     * when it holds the person's own. Its writes are known by that name alone. */
    outside?: { title: string; agent?: string };
  }): Promise<undefined | (() => Promise<Omit<RunChanges, "by"> | undefined>)>;
  /** Puts back the files of `mark` as `caller`. A file changed since is only named (`since`,
   * and nothing is done), unless it is among `over` (put back all the same) or `leave`. Answers what
   * it did, to undo in turn; undefined for nothing left to put back. It fails for a mark it does not
   * know. */
  undo?(run: {
    caller?: string;
    mark: string;
    over: readonly string[];
    leave: readonly string[];
  }): Promise<{ since: string[] } | { undone: Omit<RunChanges, "by"> } | undefined>;
  /** The command that opens a view of what the turn changed in one file, which the assistant runs as
   * `caller`; undefined for a mark or a file it does not know. */
  show?(run: {
    caller?: string;
    mark: string;
    uri: string;
    page?: string;
  }): Promise<{ command: string; args: object } | undefined>;
}
export const AgentRunHooks = adapter<AgentRunHook>("run-hook");

/** Commands a fragment adds while the runtime runs (the tools of outside MCP servers), which may not
 * be there yet when a runtime has just woken: `ready` ends once they are. Provided on the workspace;
 * waited for before an agent is told its tools. */
export interface AgentCommandsApi {
  ready(): Promise<void>;
  /** What its owner chose for one of them where it was added. It stands in place of the policy of its
   * level, and the choice for the command in the settings in place of it. */
  choiceOf?(command: string): "allow" | "review" | "ask" | "block" | undefined;
  /** The ways to outside services that its commands are, for `user`, who calls with `caller`. */
  connections?(user: string, caller?: string): Promise<OutsideConnection[]>;
}
export const AgentCommands = adapter<AgentCommandsApi>("commands");

/** A way to an outside service: what a conversation is given, or not. Its commands have the tag
 * `outside.<id>`. */
export interface OutsideConnection {
  id: string;
  /** What people call it. */
  title: string;
  /** What it reaches, in a line. */
  about: string;
  /** What it answers is restricted: a conversation that read it asks before it sends anything out. */
  restricted?: boolean;
}
/** The connections each of a member's conversations was given (`thread`, "": their own session). Only
 * a person gives one: by a command of theirs, or by their answer to the agent that asks. */
export interface GrantsApi {
  given(user: string, thread: string): Promise<string[]>;
  /** Gives the connections `ids`, or takes them back; those it has then. */
  give(user: string, thread: string, ids: string[], on: boolean): Promise<string[]>;
}
export const Grants = adapter<GrantsApi>("grants");
/** A member's conversation was given a connection, or lost one; or it read restricted data. */
export const GrantsChanged = change<{ user: string }>("grants-changed");

/** The connections there are for a member, each with whether their conversation `thread` has it: for
 * the view of a conversation. */
export interface ConnectionsApi {
  of(user: string, thread: string, caller?: string): Promise<GivenConnection[]>;
}
export const Connections = adapter<ConnectionsApi>("connections-of");

/** The tag group of commands that answer with text from outside the application (`outside.<server>`).
 * The agent calls them as tools only: in the shell a pipe would drop the mark that says so. */
export const OUTSIDE = "outside";

/** The connection a command belongs to; undefined for one that reaches no outside service. */
export const connectionOf = ({ tags }: { tags?: readonly string[] }): string | undefined =>
  tags?.find((tag) => tag.startsWith(`${OUTSIDE}.`))?.slice(OUTSIDE.length + 1);

/** The name an agent's calls carry in their token (core.sdk/access `asAgent`): path rules for agents
 * hold for them. */
export const AGENT = "assistant";
