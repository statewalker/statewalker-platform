// The notes fragment's public contract (statewalker-root#831, N1: statewalker-platform's old
// apps/notes demo rebuilt on the platform), in the fragment declaration API (ADR
// fragment-declaration-api, statewalker/statewalker-root#1012): its id, its commands with their
// title, input, output and errors (in core.sdk's schema API, plain JSON Schema as they are), its
// adapter (the only gateway to its server part), its actions point, its typed change and its view.
// It also tells what links to what among the Markdown files, where the application has the build
// fragment, whose chain keeps the index.
// Every key is `<id>/<local>`, built by `declare(ID)` from the id written once. It imports only
// core.sdk's declaration and schema API, so a build can evaluate it into `api.json`.

import type { AdapterToken, Failed } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.notes";
const { command, adapter, change, key, viewObject } = declare(ID);

const NoteSchema = s.object({
  id: s.string({ description: "The note's id: its file's address, where it is a file" }),
  text: s.string({ description: "The note's text" }),
  at: s.number({ description: "When it was added (ms)" }),
});
/** A quick note: a Markdown file, or, in an application with no project, a text the fragment's
 * instance keeps. `at` is when it was added (ms). */
export type Note = Infer<typeof NoteSchema>;

const Text = s.string({ pattern: /\S/, description: "The note's text (not empty)" });
const Id = s.string({ description: "The note's id (from list)" });
const NotFound = s.object({ id: s.string() }, { description: 'No note "{id}"' });

/** The notes, for this fragment's commands and views and for other fragments (on the workspace):
 * the only part of the runtime half that knows the server part. It acts as its caller, who lists
 * only the files they may read (src/quick.ts). */
export interface NotesApi {
  list(): Promise<Note[]>;
  /** Adds a note of `text`, trimmed. */
  add(text: string): Promise<Note>;
  /** Removes a note, and answers it; `RemoveNote`'s declared error "not-found", as data, when
   * there is none with that id (an error crossing RPC keeps none of its fields). */
  remove(id: string): Promise<Note | Failed<"not-found", { id: string }>>;
  /** Puts a removed note back, in its place in the order: its file, or one of another name where a
   * file has taken its own. */
  restore(note: Note): Promise<Note>;
}
export const Notes = adapter<NotesApi>("api");

/** The server part's methods (`ServerOf<KeptNotesApi>`, src/server.ts), for the adapter alone. */
export interface KeptNotesApi {
  /** The notes that are not files, and when each file was added, by its address. */
  kept(): Promise<{ notes: Note[]; added: Record<string, number> }>;
  /** Adds a note; with `at`, one that was added then. */
  add(text: string, at?: number): Promise<Note>;
  remove(id: string): Promise<Note | Failed<"not-found", { id: string }>>;
  /** The note `id` is the file `uri` now, added at `at`. */
  filed(id: string, uri: string, at: number): Promise<void>;
  /** The file `uri` was added, `there` being the files of the folder: when (`at`, for
   * one put back). */
  added(uri: string, there: string[], at?: number): Promise<number>;
  /** The file `uri` is no more. */
  gone(uri: string): Promise<void>;
}

/** The actions point. Any fragment provides `NoteActions` on the workspace, with a `title`
 * (translated by its own messages, `providers.org.statewalker.notes/action`), and the notes view
 * shows a button for each; the button runs it with the notes and the action's context (its
 * connection's caller), and shows its message. */
export interface NoteAction {
  run(notes: Note[], ctx: NoteActionContext): Promise<{ message: string }>;
}
/** What an action runs with: the notes view action's context (core.sdk's `Ctx`), whose
 * adapters act as the connection's caller. Its texts are the notes fragment's, so an action
 * translates its own message through `L10n`'s translator of its own fragment. */
export interface NoteActionContext {
  get<T>(token: AdapterToken<T>): T;
  /** Who pressed the button; none for the runtime's own work. */
  readonly user?: string | undefined;
}
export const NoteActions = adapter<NoteAction>("action");

/** The notes changed: one added or removed, by whatever caller. */
export const NotesChanged = change<{ added?: string; removed?: string }>("changed");

/** The notes view's object of the runtime's own work (no caller). A member has their own
 * (`notesViewOf`): it lists only the notes they may read. */
export const NotesView = viewObject("notes");
export const NOTES_VIEW = NotesView.id;
export const notesViewOf = (user: string) =>
  user ? `${NOTES_VIEW}-${encodeURIComponent(user)}` : NOTES_VIEW;
export const NOTES_TYPE = NotesView.type;

/** The setting: the folder the quick notes are files of, in the first project. */
export const NOTES_FOLDER_SETTING = key("notes-folder");

/** The notes, in the order they were added. */
export const ListNotes = command("list", {
  title: "List Notes",
  description:
    "Lists the notes, in the order they were added: the quick notes, and the note of each day. Each is a Markdown file.",
  categories: ["Notes"],
  tags: ["notes.read"],
  keywords: ["memo", "show"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ notes: s.array(NoteSchema) }),
});
/** Adds a note (its text not empty). */
export const AddNote = command("add", {
  title: "Add Note",
  description:
    "Adds a quick note: a Markdown file of the notes folder, named after its first line.",
  categories: ["Notes"],
  tags: ["notes.write"],
  keywords: ["write", "remember", "create", "memo"],
  expose: ["agent", "mcp"],
  input: { text: Text },
  output: NoteSchema,
});
/** Adds a note whose text is asked in a dialog when absent (`unavailable` with no page to ask);
 * a notification says so. */
export const NewNote = command("new-note", {
  title: "New Note…",
  categories: ["Notes"],
  tags: ["notes.write"],
  input: {
    text: s.optional(s.string({ description: "The note's text; asked when absent" })),
  },
  output: s.union([NoteSchema, s.object({ cancelled: s.literal(true) })]),
  errors: {
    empty: s.object({}, { description: "A note cannot be empty" }),
    unavailable: s.object({}, { description: "No page to ask the note's text: give it as `text`" }),
  },
});
/** Removes a note. */
export const RemoveNote = command("remove", {
  title: "Remove Note",
  description: "Removes a note of the list and its file.",
  categories: ["Notes"],
  tags: ["notes.write"],
  keywords: ["delete", "erase", "memo"],
  expose: ["agent", "mcp"],
  input: {
    id: Id,
    confirm: s.optional(
      s.boolean({
        description: "false: does not ask once more, for an agent whose call was approved already",
      }),
    ),
  },
  output: s.union([
    s.object({ id: s.string({ description: "The removed note's id" }) }),
    s.object({ cancelled: s.literal(true, { description: "The person kept it" }) }),
  ]),
  errors: {
    "not-found": NotFound,
    "nobody-to-ask": s.object(
      {},
      {
        description:
          "Nobody is there to ask: open the application's page, or pass confirm: false once the person agreed",
      },
    ),
  },
});
/** Puts back the note that was just removed: the Undo of its notice. */
export const RestoreNote = command("restore", {
  title: "Restore Note",
  categories: ["Notes"],
  tags: ["notes.write"],
  input: { id: Id, text: Text, at: s.number({ description: "When it was added (ms)" }) },
  output: NoteSchema,
});
/** A note's text, for the page to copy (and a notification). */
export const CopyNote = command("copy", {
  title: "Copy Note",
  categories: ["Notes"],
  tags: ["notes.read"],
  access: "read",
  input: { id: Id },
  output: s.object({ text: s.string({ description: "The note's text" }) }),
  errors: { "not-found": NotFound },
});
/** Opens the notes view. */
export const ShowNotes = command("show", {
  title: "Notes",
  categories: ["Notes"],
  tags: ["notes"],
  access: "read",
  output: s.object({ surfaceId: s.string({ description: "The view's surface" }) }),
});

// ---- links between notes ----

const NoteUri = s.string({ description: "The note's file: resource://<project>/<path>" });
const linkPlace = {
  uri: s.string({ description: "The note's file" }),
  line: s.integer({ minimum: 1, description: "Its line, from 1" }),
  text: s.string({ description: "The line, shortened when it is long" }),
};
const LinkPlaceSchema = s.object(linkPlace);
/** A line of a note that links to another, or names it. */
export type LinkPlace = Infer<typeof LinkPlaceSchema>;
const NoteLinkSchema = s.object({
  href: s.string({ description: "The link as it is written" }),
  line: linkPlace.line,
  text: linkPlace.text,
  uri: s.optional(s.string({ description: "The file it leads to; none for a web address" })),
  exists: s.boolean({ description: "Whether that file is there, for the caller" }),
});
/** A link written in a note. */
export type NoteLink = Infer<typeof NoteLinkSchema>;
const NoIndex = s.object({}, { description: "This application keeps no index of links" });

/** The links to a note, and those in it: only of files the caller may read. */
export const ListLinks = command("links", {
  title: "Links of a Note",
  description: "Lists the notes that link to a note (its backlinks), and those it links to.",
  categories: ["Files"],
  tags: ["links.read"],
  keywords: ["backlinks", "references"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: { uri: NoteUri },
  output: s.object({
    backlinks: s.array(LinkPlaceSchema, { description: "Where other notes link to it" }),
    links: s.array(NoteLinkSchema, { description: "The links written in it" }),
    more: s.boolean({ description: "Whether there may be others" }),
  }),
  errors: { "no-index": NoIndex },
});
/** Where other notes name a note without linking to it. */
export const ListMentions = command("mentions", {
  title: "Mentions of a Note",
  description: "Lists the places where other notes name a note without linking to it.",
  categories: ["Files"],
  tags: ["links.read"],
  keywords: ["backlinks", "references", "unlinked"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: { uri: NoteUri },
  output: s.object({
    mentions: s.array(LinkPlaceSchema, { description: "Lines with its name and no link to it" }),
    more: s.boolean({ description: "Whether there may be others" }),
  }),
  errors: { "no-index": NoIndex },
});
/** Opens the Links panel, which follows the note worked in. */
export const ShowLinks = command("show-links", {
  title: "Links",
  categories: ["Files"],
  tags: ["links", "about", "files"],
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string({ description: "The view's surface" }) }),
});

/** Shows the links and mentions of one note, for the page of the note itself or another one. */
export const ShowLinksOf = command("show-links-of", {
  title: "Links and Mentions",
  categories: ["Files"],
  tags: ["links"],
  access: "read",
  embed: "at-once",
  input: { uri: NoteUri },
  output: s.object({ surfaceId: s.string({ description: "The view's surface" }) }),
  errors: { "no-index": NoIndex },
});

// ---- tags ----

const Project = s.string({
  description: "A file or folder of the project to look in: resource://<project>/<path>",
});
const NoteTagSchema = s.object({
  tag: s.string({ description: 'The tag without its #; "roof/slate" is under "roof"' }),
  notes: s.integer({ minimum: 1, description: "How many notes have it, or one under it" }),
});
export type NoteTag = Infer<typeof NoteTagSchema>;
/** The tags of a project's notes: only of files the caller may read. */
export const ListTags = command("tags", {
  title: "Tags of the Notes",
  description: "Lists the tags used in a project's notes, with how often.",
  categories: ["Files"],
  tags: ["links.read"],
  keywords: ["labels", "topics", "hashtags"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: { uri: Project },
  output: s.object({
    tags: s.array(NoteTagSchema),
    more: s.boolean({ description: "Whether there may be others" }),
  }),
  errors: { "no-index": NoIndex },
});
/** The notes with a tag. */
export const ListTagged = command("tagged", {
  title: "Notes with a Tag",
  description: "Lists the notes that have a tag.",
  categories: ["Files"],
  tags: ["links.read"],
  keywords: ["labels", "topics", "hashtags", "find"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: {
    uri: Project,
    tag: s.string({ description: 'The tag itself: those under it ("roof/slate") are others' }),
  },
  output: s.object({
    places: s.array(LinkPlaceSchema, { description: "The lines that have it" }),
    more: s.boolean({ description: "Whether there may be others" }),
  }),
  errors: { "no-index": NoIndex },
});
/** Opens the Tags panel, for the project of the file worked in. */
export const ShowTags = command("show-tags", {
  title: "Tags",
  categories: ["Files"],
  tags: ["links", "about", "files"],
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string({ description: "The view's surface" }) }),
});
export const TAGS_TYPE = viewObject("tags-panel").type;
export const TAGS_PANEL = "NoteTags";

// ---- the map of links ----

const MapNoteSchema = s.object({
  uri: s.string({ description: "The note's file" }),
  steps: s.integer({ minimum: 0, description: "How many links away it is; 0 for the note itself" }),
});
export type MapNote = Infer<typeof MapNoteSchema>;
const Place = s.integer({ minimum: 0, description: "A note's place in `notes`" });
const NoteMapSchema = s.object({
  notes: s.array(MapNoteSchema, { description: "The nearest first" }),
  links: s.array(s.object({ from: Place, to: Place }), {
    description: "Two notes, one of which links to the other",
  }),
  more: s.boolean({ description: "Whether others are left out" }),
});
export type NoteMap = Infer<typeof NoteMapSchema>;
/** The notes linked with a note, and those linked with them. */
export const MapLinks = command("map", {
  title: "Map of a Note's Links",
  description: "Gives the notes around a note: those linked with it, and those linked with them.",
  categories: ["Files"],
  tags: ["links.read"],
  keywords: ["graph", "links", "related"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: { uri: NoteUri },
  output: NoteMapSchema,
  errors: { "no-index": NoIndex },
});
/** Opens the map of links, which follows the note worked in. */
export const ShowMap = command("show-map", {
  title: "Map of Links",
  categories: ["Files"],
  tags: ["links", "about", "files"],
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string({ description: "The view's surface" }) }),
});
export const MAP_TYPE = viewObject("map-panel").type;
export const MAP_PANEL = "NoteMap";

// ---- the daily note ----

/** Opens the note of a day, made when it isn't there: the page gives its own day. */
export const DailyNote = command("daily-note", {
  title: "Today's Note",
  description: "Opens the note of a day, today's by default, and makes it when there is none.",
  categories: ["Notes"],
  tags: ["notes.write"],
  keywords: ["journal", "diary", "today", "date", "calendar"],
  expose: ["agent", "mcp"],
  input: {
    date: s.optional(s.string({ description: "The day, as 2026-12-25; today (UTC) when absent" })),
  },
  output: s.object({
    uri: s.string({ description: "The note's file" }),
    created: s.boolean({ description: "Whether it was made now" }),
    surfaceId: s.optional(s.string({ description: "The editor that shows it" })),
  }),
  errors: {
    "not-a-day": s.object({ date: s.string() }, { description: '"{date}" is not a day' }),
    "no-project": s.object({}, { description: "There is no project to keep the note in" }),
    "no-template": s.object(
      { uri: s.string() },
      { description: "The template {uri} is not there" },
    ),
  },
});

/** The notes' links or tags may have changed. */
export const LinksChanged = change<{ version: number }>("links-changed");
/** The Links view's type (one object per member) and the client half's component that draws it. */
export const LINKS_TYPE = viewObject("links-panel").type;
export const LINKS_PANEL = "NoteLinks";
/** The same of one note (its view's `params.uri`), and what draws it. */
export const LINKS_OF_TYPE = key("links-of");
export const LINKS_OF = "LinksOfNote";
