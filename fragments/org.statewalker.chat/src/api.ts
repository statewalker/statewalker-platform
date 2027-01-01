// The chat fragment's public contract (statewalker/statewalker-platform#313): sandclaw's chat-mini
// sessions on the platform. A session is its member's alone (a command acts on its caller's), a
// list of events kept in the fragment's instance; each
// turn runs through the assistant (`RunTurn`), so its tools, policy and model are the assistant's.
// No command here is exposed to agents: no agent drives a chat. In the fragment declaration API
// (ADR fragment-declaration-api, statewalker/statewalker-root#1012): its commands with their title,
// input, output and errors (written in core.sdk's schema API, plain JSON Schema as they are),
// its adapter, its typed change and its views. Every key is `<id>/<local>`, built by `declare(ID)`
// from the id written once.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import {
  EventSchema,
  type RunChanges,
  type SessionEvent,
  type WaitingCall,
  type WaitingFile,
} from "@statewalker/fragment.assistant/api";

export type { SessionEvent };

/** A message of a session's view that got no answer. `id` is its own: a second click never means
 * another one. */
export interface Unsent {
  id: string;
  text: string;
  /** What it was sent for: sent again, a plan stays a plan. */
  mode?: Mode;
}

export const ID = "org.statewalker.chat";
const { command, adapter, change, key } = declare(ID);

const RestsSchema = s.object({
  collection: s.string({ description: "The collection: its file's URI" }),
  title: s.string({ description: "The collection's title when it was chosen" }),
  without: s.array(s.string(), {
    description: "Its documents that this chat leaves out: <project>/<path>",
  }),
});
/** The documents a session rests on: the agent finds and reads no others, by its rights
 * (statewalker/statewalker-root#1195). */
export type Rests = Infer<typeof RestsSchema>;

/** What a session's next message is for: `plan`, its agent only reads and answers with a plan (its
 * token writes nothing); `build`, it does what its user's rights and policy let it. */
const ModeSchema = s.enum(["build", "plan"], {
  description: "`plan`: the agent only reads, and answers with a plan; `build`: it does the work",
});
export type Mode = Infer<typeof ModeSchema>;

const SessionSchema = s.object({
  id: s.string({ description: "The session's id" }),
  title: s.string({ description: "Its title (empty until its first message)" }),
  created: s.number({ description: "When it was created (ms since the epoch)" }),
  updated: s.number({ description: "When it last changed (ms since the epoch)" }),
  about: s.optional(
    s.string({ description: "The file it is about, whose page it is shown in: its resource URI" }),
  ),
  rests: s.optional(RestsSchema),
  own: s.optional(
    s.literal(true, { description: "The conversation the assistant had before there were chats" }),
  ),
  mode: s.optional(
    s.literal("plan", { description: "Its next message asks for a plan; none: for the work" }),
  ),
});
/** A session, as the list shows it. */
export type ChatSession = Infer<typeof SessionSchema>;

const EventsSchema = s.object({
  events: s.array(EventSchema, { description: "The session's events, oldest first" }),
});
const Id = s.string({ description: "The session's id (from list)" });
const Surface = s.object({ surfaceId: s.string({ description: "The view's surface" }) });
/** No session of the caller's with that id (another member's is not theirs). */
const NotFound = s.object({ id: s.string() }, { description: 'No session "{id}"' });
/** The collection is gone, or its member may no longer read it: nothing is asked of all the
 * documents instead. */
const NoCollection = s.object(
  { collection: s.string() },
  {
    description:
      "The collection of this chat can't be read: {collection}. Choose another, or all documents",
  },
);
const TooMany = s.object(
  {},
  { description: "Too many documents are left out one by one: change the collection instead" },
);

// a record of schemas is a strict object: `{ id: Id }` takes `id` and nothing else

/** The part of a session's view state (`ViewState`) that holds what is typed and not sent. */
export const DRAFT = "text";
/** The longest text a session is opened with, in characters. */
export const MAX_DRAFT = 20_000;
/** A new session (untitled: its first message names it), opened in its view. */
export const NewSession = command("new", {
  title: "New Chat",
  categories: ["Assistant"],
  tags: ["chats.write"],
  input: {
    title: s.optional(s.string({ description: "Its title; none: its first message's" })),
    collection: s.optional(
      s.string({
        description: "The collection it rests on (its file's URI); none: every document",
      }),
    ),
    draft: s.optional(
      s.string({
        maxLength: MAX_DRAFT,
        description: "A message written for its user, who sends it, changes it or not",
      }),
    ),
  },
  output: s.object({
    id: s.string({ description: "The new session's id" }),
    surfaceId: s.string({ description: "Its view's surface" }),
  }),
  errors: { "no-collection": NoCollection, "too-many": TooMany },
});
/** Chooses what a session rests on from its next message on: a collection, without some of its
 * documents, or every document the caller's agent may read. */
export const RestOn = command("rest-on", {
  title: "Choose the Documents of the Chat",
  categories: ["Assistant"],
  tags: ["chats.write"],
  input: {
    id: Id,
    collection: s.optional(
      s.string({ description: "The collection (its file's URI); every document when absent" }),
    ),
    without: s.optional(
      s.array(s.string(), {
        description: "Its documents to leave out: <project>/<path>, as its list names them",
      }),
    ),
  },
  output: SessionSchema,
  errors: { "not-found": NotFound, "no-collection": NoCollection, "too-many": TooMany },
});
/** Chooses what a session's next messages are for: a plan, or the work. */
export const SetMode = command("mode", {
  title: "Plan or Build in the Chat",
  categories: ["Assistant"],
  tags: ["chats.write"],
  input: { id: Id, mode: ModeSchema },
  output: SessionSchema,
  errors: { "not-found": NotFound },
});
/** The most elements a message is sent with. */
export const MAX_CHOSEN = 10;
const ElementSchema = s.object({
  tag: s.string({ maxLength: 61, description: "Its tag: button" }),
  name: s.string({ maxLength: 200, description: "What it says, or what names it" }),
  html: s.optional(s.string({ maxLength: 300, description: "Its opening tag" })),
  page: s.optional(s.string({ maxLength: 500, description: "The page's address in its site" })),
  path: s.optional(s.string({ maxLength: 500, description: "A selector that finds it there" })),
  places: s.array(
    s.object({
      uri: s.string({ maxLength: 1000, description: "The file: resource://<project>/<path>" }),
      line: s.optional(s.integer({ minimum: 1, description: "The line there, from 1" })),
    }),
    { maxItems: 4, description: "Where it is written, the nearest first; none when not known" },
  ),
});
/** An element of a previewed page that the user points at. Its texts are the page's own. */
export type ChosenElement = Infer<typeof ElementSchema>;
/** An element's name as a person reads it: `button “Add”`. */
export const elementName = ({ tag, name }: Pick<ChosenElement, "tag" | "name">): string =>
  name ? `${tag} “${name.length > 40 ? `${name.slice(0, 39)}…` : name}”` : tag;
/** One that waits in a session's view for the next message. */
export interface WaitingElement extends ChosenElement {
  key: string;
}
/** Puts elements of a previewed page in the caller's message box, to be sent with what they write:
 * of the session they opened last, or of a new one when none is open. */
export const PointAt = command("point-at", {
  title: "Ask About These Elements",
  categories: ["Assistant"],
  tags: ["chats"],
  access: "read",
  input: {
    elements: s.array(ElementSchema, { minItems: 1, maxItems: MAX_CHOSEN, description: "Them" }),
  },
  output: s.object({
    id: s.string({ description: "The session's id" }),
    surfaceId: s.string({ description: "Its view's surface" }),
  }),
  errors: {
    "too-many-elements": s.object(
      {},
      { description: "The message has enough elements: send it, or remove some" },
    ),
  },
});
/** Takes elements out of the message box of a session's view: removed, or sent. */
export const LetGo = command("let-go", {
  title: "Remove Chosen Elements",
  categories: ["Assistant"],
  tags: ["chats.write"],
  access: "read",
  input: {
    view: s.string({ description: "The session's view (its surface)" }),
    keys: s.array(s.string(), { description: "Their keys there" }),
  },
  output: s.object({ left: s.integer({ minimum: 0, description: "How many stay" }) }),
});
/** The sessions, the last changed first. */
export const ListSessions = command("list", {
  title: "Chats",
  categories: ["Assistant"],
  tags: ["chats.read"],
  access: "read",
  input: {},
  output: s.object({
    sessions: s.array(SessionSchema, { description: "The sessions, the last changed first" }),
  }),
});
/** The sessions whose title or messages hold a text, the last changed first. */
export const FindSessions = command("find", {
  title: "Find in Chats",
  categories: ["Assistant"],
  tags: ["chats.read"],
  access: "read",
  input: { query: s.string({ description: "What was said, or a part of a title" }) },
  output: s.object({
    found: s.array(
      s.object({
        id: s.string({ description: "The session's id" }),
        passage: s.optional(
          s.string({ description: "What was said there (none: only its title matches)" }),
        ),
      }),
      { description: "The sessions found, the last changed first; case and accents are ignored" },
    ),
  }),
});
/** Sends the user's text to a session and runs its turn: the events it added. `mode` is
 * this message's alone; none, the session's. */
export const SendMessage = command("send", {
  title: "Send to the Chat",
  categories: ["Assistant"],
  tags: ["chats.run"],
  input: {
    id: Id,
    text: s.string({ description: "What the user says (not empty)" }),
    stream: s.optional(
      s.string({ description: "A key of TurnStreams the turn's progress goes to" }),
    ),
    mode: s.optional(ModeSchema),
  },
  output: EventsSchema,
  errors: {
    "not-found": NotFound,
    empty: s.object({}, { description: "Nothing to send" }),
    "no-collection": NoCollection,
    "too-many": TooMany,
    // the assistant's turn, where no agents run (plain Node, no model chosen): why
    unavailable: s.object({ reason: s.string() }, { description: "{reason}" }),
  },
});
/** Opens a new session and sends `text` as its first message. It answers once the turn runs, not
 * when it ends: the session's view shows it, and `history` has it after. */
export const AskNew = command("ask-new", {
  title: "Ask in a New Chat",
  categories: ["Assistant"],
  tags: ["chats.run"],
  input: {
    text: s.string({
      pattern: /\S/,
      maxLength: MAX_DRAFT,
      description: "What the user says (not empty)",
    }),
    mode: s.optional(ModeSchema),
  },
  output: s.object({
    id: s.string({ description: "The new session's id" }),
    surfaceId: s.string({ description: "Its view's surface" }),
  }),
});
/** Stops a session's running turn, and no other session's: whether one was running. Its `send`
 * ends, with what the turn added so far. */
export const StopSession = command("stop", {
  title: "Stop the Chat",
  categories: ["Assistant"],
  tags: ["chats.run"],
  input: { id: Id },
  output: s.object({ stopped: s.boolean({ description: "Whether a turn was running" }) }),
  errors: { "not-found": NotFound },
});
const Named = s.object({
  files: s.array(
    s.object({
      path: s.string({ description: 'The project, then the path in it: "/notes/plan.md"' }),
      folder: s.optional(s.literal(true, { description: "A folder" })),
    }),
    { description: "The first few, the best match first" },
  ),
});
/** The files and folders a message can name: those the caller's agent may read whose name holds
 * `query`, as the paths its file tools take. */
export const FindFiles = command("find-files", {
  title: "Find a File to Name",
  categories: ["Assistant"],
  tags: ["chats.read"],
  access: "read",
  input: {
    query: s.string({ description: "A part of the name; empty, the topmost" }),
    id: s.optional(s.string({ description: "The session: only of the documents it rests on" })),
  },
  output: Named,
});
/** Files and folders as a message names them: the paths the agent's file tools take, those the
 * caller's agent may not read left out. For files dragged into a message. */
export const NameFiles = command("name-files", {
  title: "Name Files in a Message",
  categories: ["Assistant"],
  tags: ["chats.read"],
  access: "read",
  input: {
    uris: s.array(s.string(), {
      maxItems: 50,
      description: "Resource URIs: resource://<project>/<path>",
    }),
  },
  output: Named,
});
/** A session's events, oldest first. */
export const SessionHistory = command("history", {
  title: "Chat History",
  categories: ["Assistant"],
  tags: ["chats.read"],
  access: "read",
  input: { id: Id },
  output: EventsSchema,
  errors: { "not-found": NotFound },
});
/** Keeps an answer as a page: in the project of what the session rests on or is about, else in the
 * first one its member may write to. Kept twice, it is the same page. Only where all who may read
 * the page may read what the answer was made from. */
export const KeepAnswer = command("keep-answer", {
  title: "Save the Answer as a Page",
  categories: ["Assistant"],
  tags: ["chats.write"],
  input: {
    id: Id,
    event: s.integer({ minimum: 0, description: "The answer: its place in the history, from 0" }),
  },
  output: s.object({ uri: s.string({ description: "The page" }) }),
  errors: {
    "not-found": NotFound,
    "no-answer": s.object({}, { description: "There is no answer to save there" }),
    "not-for-all": s.object(
      {},
      {
        description:
          "Not everyone who could read the page may read the documents of this answer: see the path rules",
      },
    ),
    "no-project": s.object({}, { description: "There is no project you may write to" }),
  },
});
const Changed = (description: string) => s.optional(s.array(s.string(), { description }));
/** Puts back the files that a turn of a session changed, and no others; undone already, makes the
 * changes again. With a file changed since that is in neither `over` nor `leave` nothing is done,
 * and `since` names it. */
export const UndoTurn = command("undo-turn", {
  title: "Undo What an Answer Changed",
  categories: ["Assistant"],
  tags: ["chats.write"],
  input: {
    id: Id,
    mark: s.string({ description: "The turn's changes: the `mark` of its last event's `changes`" }),
    over: Changed("Files changed since, to put back all the same: their URIs"),
    leave: Changed("Files changed since, to leave as they are: their URIs"),
  },
  output: s.object({
    since: Changed("The files changed since, by their URIs: nothing was done"),
  }),
  errors: {
    "not-found": NotFound,
    "no-changes": s.object({}, { description: "This answer has nothing to undo any more" }),
  },
});
/** Accepts or discards what waits for review in a session (the assistant's `DecideCalls`); what was
 * accepted joins the session with its Undo, as a turn's changes do. With a file changed since that
 * is not in `over` nothing is done, and `since` names it. */
export const ReviewChanges = command("review-changes", {
  title: "Accept or Discard What Waits in a Chat",
  categories: ["Assistant"],
  tags: ["chats"],
  // each change is written, or run, with the checks of its own
  access: "read",
  input: {
    id: Id,
    ids: s.array(s.string(), { description: "The calls, by their ids" }),
    uris: s.array(s.string(), { description: "The files, by their URIs" }),
    accept: s.boolean({ description: "Whether they are made; discarded otherwise" }),
    over: Changed("Files changed since, to write all the same: their URIs"),
    shown: s.optional(
      s.number({
        description:
          "The latest `at` of the files that were shown: one the agent changed after it is not written",
      }),
    ),
  },
  output: s.object({
    since: Changed("The files changed since, by their URIs: nothing was done"),
  }),
  errors: { "not-found": NotFound },
});
/** Renames a session. */
export const RenameSession = command("rename", {
  title: "Rename Chat",
  categories: ["Assistant"],
  tags: ["chats.write"],
  input: { id: Id, title: s.string({ description: "Its new title (not empty)" }) },
  output: SessionSchema,
  errors: {
    "not-found": NotFound,
    "no-title": s.object({}, { description: "A title cannot be empty" }),
  },
});
/** Deletes a session and closes its view. Its notice offers Undo; after a day it is gone. One whose
 * agent waits for decisions on its changes goes for good, and so does the assistant's own: the list
 * asks before it deletes these. */
export const DeleteSession = command("delete", {
  title: "Delete Chat",
  categories: ["Assistant"],
  tags: ["chats.write"],
  input: {
    id: Id,
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: s.union([
    s.object({ ok: s.literal(true, { description: "Deleted" }) }),
    s.object({ cancelled: s.literal(true, { description: "The person kept it" }) }),
  ]),
  errors: { "not-found": NotFound },
});
/** Brings a deleted session back, with what was said there (the Undo of its notice). */
export const RestoreSession = command("restore", {
  title: "Bring a Deleted Chat Back",
  categories: ["Assistant"],
  tags: ["chats.write"],
  input: { id: Id },
  output: SessionSchema,
  errors: { "not-found": NotFound },
});
/** Opens a chat where nothing was said yet: the caller's, if they have one, else a new one. */
export const StartChat = command("start", {
  title: "New Chat",
  categories: ["Assistant"],
  tags: ["chats"],
  access: "read",
  output: Surface,
});
/** Opens the caller's last chat, a new one when they have none. */
export const LastChat = command("last", {
  title: "Last Chat",
  categories: ["Assistant"],
  tags: ["chats"],
  access: "read",
  output: Surface,
});
/** Opens a session's view. */
export const OpenSession = command("open", {
  title: "Open Chat",
  categories: ["Assistant"],
  tags: ["chats"],
  access: "read",
  input: { id: Id },
  output: Surface,
  errors: { "not-found": NotFound },
});
/** The caller's own conversation about a page, to show in it (`embed`): another reader of the page has
 * another. It is a session like the others from its first message on. */
export const PageChat = command("page", {
  title: "Ask About This Page",
  categories: ["Assistant"],
  tags: ["chats"],
  access: "read",
  embed: "at-once",
  embedIn: "about",
  input: {
    about: s.optional(
      s.string({ description: "The page's file (resource://<project>/<path>): the one it is in" }),
    ),
  },
  output: Surface,
  errors: {
    "no-page": s.object({}, { description: "Name the page's file as `about`" }),
  },
});
/** The caller's conversation about a file, as a tab of its own: the same one its page shows
 * (`PageChat`). */
export const AskAbout = command("ask-about", {
  title: "Ask About This File",
  categories: ["Assistant"],
  tags: ["chats"],
  access: "read",
  input: { uri: s.string({ description: "The file: resource://<project>/<path>" }) },
  output: Surface,
  errors: {
    "not-a-file": s.object({}, { description: "Name a file" }),
  },
});
/** Shows what a tool of a session answered, in the session's view: as its command's results are drawn
 * (`resultView`). The command is not run again. */
export const ShowAnswer = command("show-answer", {
  title: "Show a Tool's Answer",
  categories: ["Assistant"],
  tags: ["chats"],
  access: "read",
  input: {
    view: s.string({ description: "The session's view (its surface)" }),
    call: s.string({ description: "The call there (its slot)" }),
  },
  output: s.object({
    shown: s.boolean({ description: "Whether it can be drawn: its text is all there is, else" }),
  }),
});
/** Opens the Sessions view. */
export const ShowSessions = command("sessions", {
  title: "Chats",
  categories: ["Assistant"],
  tags: ["chats", "assistant"],
  access: "read",
  output: Surface,
});

/** Opens the list of what waits for the caller's review, in all their chats. */
export const ShowReviews = command("reviews", {
  title: "Changes to Review",
  categories: ["Assistant"],
  tags: ["chats", "activity"],
  access: "read",
  output: Surface,
  keywords: ["review", "accept", "discard", "agent", "waiting", "draft"],
});

/** A session found, and what was said there. */
export interface FoundSession {
  id: string;
  passage?: string;
}

/** Each member's sessions, kept by the server part (`user`: whose, "" the runtime's own): the
 * only part of the runtime half that knows the server part. It acts as its caller. The server
 * part's methods are checked against it (`ServerOf<ChatsApi>`, src/server.ts). */
export interface ChatsApi {
  /** A member's sessions, the last changed first. */
  list(user: string): Promise<ChatSession[]>;
  /** The member's sessions that hold `query`, each with the newest passage that does. */
  search(user: string, query: string): Promise<FoundSession[]>;
  /** A new session; with `about`, the member's one about that file, made when there is none. */
  create(user: string, title: string, now: number, about?: string): Promise<ChatSession>;
  /** A member's session; null for none of theirs with that id. */
  find(user: string, id: string): Promise<ChatSession | null>;
  rename(user: string, id: string, title: string, now: number): Promise<ChatSession>;
  /** What a member's session rests on; null: every document. */
  rest(user: string, id: string, rests: Rests | null): Promise<ChatSession>;
  /** What its next messages are for. */
  mode(user: string, id: string, mode: Mode): Promise<ChatSession>;
  /** Takes it off the list; `restore` puts it back, within a day, unless it goes `forGood`. */
  remove(user: string, id: string, forGood?: boolean): Promise<void>;
  /** null: it is gone for good. */
  restore(user: string, id: string): Promise<ChatSession | null>;
  events(user: string, id: string): Promise<SessionEvent[]>;
  /** Adds `events` to the member's `own` session, made when there is none; those it holds already
   * are not added again. */
  adopt(user: string, events: SessionEvent[], title: string, now: number): Promise<ChatSession>;
  /** Adds a turn's events; an untitled session takes `title`. */
  append(
    user: string,
    id: string,
    events: SessionEvent[],
    title: string,
    now: number,
  ): Promise<ChatSession>;
  /** The turn whose changes had `mark` has `changes` now; whether a session of theirs had it. */
  turned(user: string, id: string, mark: string, changes: RunChanges): Promise<boolean>;
}
export const Chats = adapter<ChatsApi>("chats");

/** A member's sessions changed (one created, renamed, removed, or its events grew): their
 * Sessions view and the session's view read again. */
export const ChatsChanged = change<{ user: string; id: string }>("changed");

/** A member's part of a view id: lower case letters, digits and hyphens. */
const part = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
/** The Sessions view: one per member (its `params.user`). */
export const SESSIONS_VIEW_PREFIX = "chat-list-";
export const sessionsView = (user: string) => `${SESSIONS_VIEW_PREFIX}${part(user)}`;
export const SESSIONS_TYPE = key("sessions");
/** The view of all that waits for a member's review. */
export const reviewsView = (user: string) => `chat-reviews-${part(user)}`;
export const REVIEWS_TYPE = key("reviews");
/** What waits in one conversation of the member's. */
export interface ReviewGroup {
  /** The chat; "": the conversation is in no chat here. */
  session: string;
  thread: string;
  title: string;
  calls: WaitingCall[];
  files: WaitingFile[];
}
/** What was decided lately, as it is shown. */
export interface ReviewedChange {
  /** The chat it was made in, and its title; "" for none. */
  session: string;
  chat: string;
  /** The command's title; none: a file. */
  title?: string;
  about: string;
  accepted: boolean;
  at: number;
}
/** A session's view: one per session (`params.user`, `params.session`). */
export const SESSION_TYPE = key("session");
export const SESSION_VIEW_PREFIX = "chat-session-";
export const sessionView = (user: string, id: string) =>
  `${SESSION_VIEW_PREFIX}${part(user)}-${part(id)}`;

/** The view of a member's conversation about a file (`params.user`, `params.about`), there before its
 * session is. */
export const pageChatView = (user: string, uri: string) =>
  `${SESSION_VIEW_PREFIX}about-${encodeURIComponent(user)}-${uri}`;

/** The client half's components: each draws its view object's whole data model. */
export const CHAT_SESSION = "ChatSession";
export const CHAT_SESSIONS = "ChatSessions";
export const CHAT_REVIEWS = "ChatReviews";
