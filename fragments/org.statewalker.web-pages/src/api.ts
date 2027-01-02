// The web-pages fragment's public contract: its id, its commands with their title, input, output
// and errors, and the point where the bytes of a page come from.

import type { ResultOf } from "@statewalker/core.sdk";
import { SENDS_OUT } from "@statewalker/core.sdk";
import { declare, type SchemaLike, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.web-pages";
const { command, adapter } = declare(ID);

/** What a server answers for one address, a redirect as it is. */
export interface PageAnswer {
  /** The HTTP status. */
  status: number;
  /** The `content-type`, with its charset. */
  type: string;
  /** Where a redirect leads, as the server says it. */
  location?: string;
  /** The address read in the end, where the source followed redirects by itself (a browser does). */
  address?: string;
  /** Its bytes, as they come. */
  body?: ReadableStream<Uint8Array> | null;
}

/** Where the bytes of a page come from. The fragment's own asks the network, for public addresses
 * alone. Another fragment may take its place with a higher priority: one that reads through a
 * browser, or an application's own network. */
export interface PageSourceApi {
  read(address: string, signal: AbortSignal): Promise<PageAnswer>;
}
export const PageSource = adapter<PageSourceApi>("page-source");

const error = <P extends Readonly<Record<string, SchemaLike>>>(entries: P, message: string) =>
  s.object(entries, { description: message });

const At = { address: s.string() };
/** Why a page can't be kept. */
const reading = {
  "not-an-address": error(At, "Not the address of a web page: {address}"),
  "not-public": error(At, "Only public addresses are read, not {address}"),
  unreachable: error(At, "{address} can't be reached"),
  refused: error({ ...At, status: s.integer() }, "{address} answers with the error {status}"),
  "not-a-page": error({ ...At, type: s.string() }, "{address} is no web page ({type})"),
  "needs-a-browser": error(
    At,
    "{address} shows its text only once a browser has run its scripts: open it, copy its text, and paste it instead",
  ),
  "too-large": error(At, "{address} is too large to be read"),
  "no-text": error(At, "No text was found at {address}"),
} as const;
const storing = {
  "bad-uri": error({ uri: s.string() }, "Not a resource URI of this workspace: {uri}"),
  "storage-unavailable": error(
    { storage: s.string() },
    "This storage is kept by a browser ({storage}): open the app there",
  ),
  "not-a-folder": error({ uri: s.string() }, "{uri} is not a folder"),
  "no-folder": error({}, "Say which folder to put it in"),
} as const;
/** A dialog with no page to show it: a caller with no page passes the answer as an argument. */
const Unavailable = error({ title: s.string() }, 'unavailable: no page to ask "{title}"');
const Cancelled = s.object({ cancelled: s.literal(true) });
const Folder = s.optional(
  s.string({
    description:
      "The folder it is put in (resource://<project>/<path>); the one chosen in the explorer when absent",
  }),
);
const Kept = s.object({
  uri: s.string({ description: "The Markdown file" }),
  title: s.string(),
  length: s.integer({ minimum: 0, description: "The length of its text, in characters" }),
});

/** The longest address read. */
export const MAX_ADDRESS = 2000;

/** Keeps a web page's main text as a Markdown file, with its address and the date. */
export const AddPage = command("add-page", {
  title: "Add a Web Page…",
  description:
    "Reads the web page at a public address and keeps its main text as a Markdown file of a project, with its address and the date.",
  categories: ["Files"],
  tags: ["files.write.web", SENDS_OUT],
  keywords: ["url", "link", "site", "article", "download", "save", "import", "source"],
  expose: ["agent", "mcp"],
  input: {
    address: s.optional(
      s.string({
        maxLength: MAX_ADDRESS,
        description: "The page's address (https://…); asked when absent",
      }),
    ),
    folder: Folder,
  },
  output: s.union([Kept, Cancelled]),
  errors: { ...reading, ...storing, unavailable: Unavailable },
});

/** Keeps text as a Markdown file with a title. */
export const AddText = command("add-text", {
  title: "Add Pasted Text…",
  description: "Keeps text as a Markdown file of a project, under a title.",
  categories: ["Files"],
  tags: ["files.write.web"],
  keywords: ["paste", "clipboard", "note", "import", "source"],
  expose: ["agent", "mcp"],
  input: {
    text: s.optional(
      s.string({ maxLength: 2_000_000, description: "The text; asked when absent" }),
    ),
    title: s.optional(
      s.string({ maxLength: 300, description: "Its title; its first line when absent" }),
    ),
    folder: Folder,
  },
  output: s.union([Kept, Cancelled]),
  errors: {
    ...storing,
    empty: error({}, "There is no text to keep"),
    unavailable: Unavailable,
  },
});

/** The most pieces of text `read-again` tells, and their longest. */
export const MAX_TOLD = 20;
export const MAX_PIECE = 300;
const Pieces = (what: string) =>
  s.array(s.string(), {
    description: `${what}: the first ${MAX_TOLD}, cut at ${MAX_PIECE} characters`,
  });

/** Reads the page a file was made from again, and tells what changed. */
export const ReadAgain = command("read-again", {
  title: "Read the page again",
  description:
    "Reads the web page a Markdown file was made from again, writes what changed into the file, and tells it.",
  categories: ["Files"],
  tags: ["files.write.web", SENDS_OUT],
  keywords: ["refresh", "update", "reload", "sync", "changes"],
  expose: ["agent", "mcp"],
  input: {
    uri: s.string({ description: "The file made from a page (resource://<project>/<path>)" }),
    replace: s.optional(
      s.boolean({
        description: "Whether to replace a text that was edited since; asked when absent",
      }),
    ),
  },
  output: s.union([
    s.object({
      uri: s.string(),
      title: s.string(),
      changed: s.boolean({ description: "Whether the page says something else than the file did" }),
      added: Pieces("The paragraphs that are new"),
      removed: Pieces("The paragraphs that are gone"),
      addedCount: s.integer({ minimum: 0 }),
      removedCount: s.integer({ minimum: 0 }),
    }),
    Cancelled,
  ]),
  errors: {
    ...reading,
    "bad-uri": storing["bad-uri"],
    "storage-unavailable": storing["storage-unavailable"],
    "no-page": error({ uri: s.string() }, "{uri} was not made from a web page"),
    edited: error(
      { uri: s.string() },
      "{uri} was edited since the page was read: reading it again replaces its text",
    ),
  },
});

/** The e-book reader's component, drawn by the client half (client.ts). */
export const EBOOK_READER = "EbookReader";
export interface EbookReaderProps {
  uri: string;
  /** What is said of the book (`Ebook`), as JSON: a component's properties are texts. */
  book?: string;
}
export interface Ebook {
  /** Its sections, in reading order. */
  sections: readonly { key: string; title: string; level: number }[];
  /** Why it can't be read; empty when it can. */
  problem: string;
  labels: Readonly<Record<string, string>>;
  /** The file's revision: a new one is read again. */
  rev: string;
}

export type PageChanges = Exclude<ResultOf<typeof ReadAgain>, { cancelled: true }>;
