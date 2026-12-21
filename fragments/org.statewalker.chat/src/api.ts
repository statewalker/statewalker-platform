// The chat fragment's public contract (statewalker/statewalker-platform#313): sandclaw's chat-mini
// sessions on the platform. A session is its member's alone (a command acts on its caller's), a
// list of events kept in the fragment's instance; each
// turn runs through the assistant (`RunTurn`), so its tools, policy and model are the assistant's.
// No command here is exposed to agents: no agent drives a chat. In the fragment declaration API
// (ADR fragment-declaration-api, statewalker/statewalker-root#1012): its commands with their title,
// input, output and errors (in Valibot, plain JSON Schema at run time), its adapter, its typed
// change and its views.

import { adapterToken, changeToken, commandToken } from "@statewalker/core.kernel";
import type { SessionEvent } from "@statewalker/fragment.assistant/api";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export type { SessionEvent };

export const ID = "org.statewalker.chat";

const SessionSchema = v.object({
  id: v.pipe(v.string(), v.description("The session's id")),
  title: v.pipe(v.string(), v.description("Its title (empty until its first message)")),
  created: v.pipe(v.number(), v.description("When it was created (ms since the epoch)")),
  updated: v.pipe(v.number(), v.description("When it last changed (ms since the epoch)")),
});
/** A session, as the list shows it. */
export type ChatSession = v.InferOutput<typeof SessionSchema>;

const EventsSchema = v.object({
  events: v.pipe(
    v.array(
      v.object({ role: v.picklist(["user", "agent", "tool"]), text: v.string(), at: v.number() }),
    ),
    v.description("The session's events, oldest first"),
  ),
});
const Id = v.pipe(v.string(), v.description("The session's id (from list)"));
const Surface = json(
  v.object({ surfaceId: v.pipe(v.string(), v.description("The view's surface")) }),
);
/** No session of the caller's with that id (another member's is not theirs). */
const NotFound = json(v.pipe(v.object({ id: v.string() }), v.description('No session "{id}"')));

/** A new session (untitled: its first message names it), opened in its view. */
export const NewSession = commandToken(`${ID}/new`, {
  title: "New Chat",
  input: json(
    v.strictObject({
      title: v.optional(v.pipe(v.string(), v.description("Its title; none: its first message's"))),
    }),
  ),
  output: json(
    v.object({
      id: v.pipe(v.string(), v.description("The new session's id")),
      surfaceId: v.pipe(v.string(), v.description("Its view's surface")),
    }),
  ),
});
/** The sessions, the last changed first. */
export const ListSessions = commandToken(`${ID}/list`, {
  title: "Chats",
  access: "read",
  input: json(v.strictObject({})),
  output: json(
    v.object({
      sessions: v.pipe(
        v.array(SessionSchema),
        v.description("The sessions, the last changed first"),
      ),
    }),
  ),
});
/** Sends the user's text to a session and runs its turn: the events it added. */
export const SendMessage = commandToken(`${ID}/send`, {
  title: "Send to the Chat",
  input: json(
    v.strictObject({
      id: Id,
      text: v.pipe(v.string(), v.description("What the user says (not empty)")),
      stream: v.optional(
        v.pipe(v.string(), v.description("A key of TurnStreams the turn's progress goes to")),
      ),
    }),
  ),
  output: json(EventsSchema),
  errors: {
    "not-found": NotFound,
    empty: json(v.pipe(v.object({}), v.description("Nothing to send"))),
    // the assistant's turn, where no agents run (plain Node, no model chosen): why
    unavailable: json(v.pipe(v.object({ reason: v.string() }), v.description("{reason}"))),
  },
});
/** A session's events, oldest first. */
export const SessionHistory = commandToken(`${ID}/history`, {
  title: "Chat History",
  access: "read",
  input: json(v.strictObject({ id: Id })),
  output: json(EventsSchema),
  errors: { "not-found": NotFound },
});
/** Renames a session. */
export const RenameSession = commandToken(`${ID}/rename`, {
  title: "Rename Chat",
  input: json(
    v.strictObject({
      id: Id,
      title: v.pipe(v.string(), v.description("Its new title (not empty)")),
    }),
  ),
  output: json(SessionSchema),
  errors: {
    "not-found": NotFound,
    "no-title": json(v.pipe(v.object({}), v.description("A title cannot be empty"))),
  },
});
/** Deletes a session and closes its view. */
export const DeleteSession = commandToken(`${ID}/delete`, {
  title: "Delete Chat",
  input: json(v.strictObject({ id: Id })),
  output: json(v.object({ ok: v.pipe(v.literal(true), v.description("Deleted")) })),
  errors: { "not-found": NotFound },
});
/** Opens a session's view. */
export const OpenSession = commandToken(`${ID}/open`, {
  title: "Open Chat",
  access: "read",
  input: json(v.strictObject({ id: Id })),
  output: Surface,
  errors: { "not-found": NotFound },
});
/** Opens the Sessions view. */
export const ShowSessions = commandToken(`${ID}/sessions`, {
  title: "Chats",
  access: "read",
  output: Surface,
});

/** Each member's sessions, kept by the server part (`user`: whose, "" the runtime's own): the
 * only part of the runtime half that knows the server part. It acts as its caller. */
export interface ChatsApi {
  /** A member's sessions, the last changed first. */
  list(user: string): Promise<ChatSession[]>;
  create(user: string, title: string, now: number): Promise<ChatSession>;
  /** A member's session; undefined for none of theirs with that id. */
  find(user: string, id: string): Promise<ChatSession | undefined>;
  rename(user: string, id: string, title: string, now: number): Promise<ChatSession>;
  remove(user: string, id: string): Promise<void>;
  events(user: string, id: string): Promise<SessionEvent[]>;
  /** Adds a turn's events; an untitled session takes `title`. */
  append(
    user: string,
    id: string,
    events: SessionEvent[],
    title: string,
    now: number,
  ): Promise<ChatSession>;
}
export const Chats = adapterToken<ChatsApi>(`${ID}/chats`);

/** A member's sessions changed (one created, renamed, removed, or its events grew): their
 * Sessions view and the session's view read again. */
export const ChatsChanged = changeToken<{ user: string; id: string }>(`${ID}/changed`);

/** A member's part of a view id: lower case letters, digits and hyphens. */
const part = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
/** The Sessions view: one per member (its `params.user`). */
export const SESSIONS_VIEW_PREFIX = "chat-list-";
export const sessionsView = (user: string) => `${SESSIONS_VIEW_PREFIX}${part(user)}`;
export const SESSIONS_TYPE = `${ID}/sessions`;
/** A session's view: one per session (`params.user`, `params.session`). */
export const SESSION_TYPE = `${ID}/session`;
export const SESSION_VIEW_PREFIX = "chat-session-";
export const sessionView = (user: string, id: string) =>
  `${SESSION_VIEW_PREFIX}${part(user)}-${part(id)}`;

/** The client half's components: each draws its view object's whole data model. */
export const CHAT_SESSION = "ChatSession";
export const CHAT_SESSIONS = "ChatSessions";
