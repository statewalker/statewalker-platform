// The folder synchronization fragment's public contract: pairs of folders, on any storages, whose
// files are kept the same, both ways. A pair is synchronized when a file of either folder changes,
// and looked at whole from time to time, for what changed outside the application.

import { SENDS_OUT } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import { ASK_FIRST } from "@statewalker/fragment.assistant/api";

export const ID = "org.statewalker.folder-sync";
const { command, adapter, change, key } = declare(ID);

/** Where a pair stands. */
export const PAIR_STATES = [
  /** Not looked at yet. */
  "waiting",
  /** Its files are being listed, or copied. */
  "looking",
  "syncing",
  /** A storage cannot be reached, or a file could not be copied: tried again by itself. */
  "error",
  /** Files wait for a person: changed on both sides, or many deleted at once. */
  "attention",
  "synced",
] as const;
export type PairState = (typeof PAIR_STATES)[number];

const Folder = s.string({ description: "A folder of the pair, by its URI" });
const Uri = s.string({ description: "A file or a folder, by its URI" });
const NoPair = s.object({ uri: s.string() }, { description: "{uri} is paired with no folder" });
const ReadOnly = s.object({ uri: s.string() }, { description: "You may not change {uri}" });

export const PairInfo = s.object({
  id: s.string({ description: "The pair's own name, for the other commands" }),
  a: Folder,
  b: Folder,
  state: s.enum(PAIR_STATES),
  files: s.integer({ description: "Files that are the same in both folders" }),
  done: s.integer({ description: "Files looked at in this run" }),
  total: s.integer({ description: "Files to look at in this run" }),
  at: s.optional(s.integer({ description: "When both folders were last looked at, in ms" })),
  conflicts: s.array(s.string(), { description: "Files changed in both folders, by their paths" }),
  deleted: s.integer({ description: "Files deleted together, waiting for a person's yes" }),
  failed: s.array(s.object({ path: s.string(), error: s.string() })),
  leftOut: s.integer({ description: "Files not copied, as fewer people may read them" }),
  error: s.optional(s.string()),
});
export type PairInfo = Infer<typeof PairInfo>;

const PAIRING = {
  "not-a-folder": s.object({ uri: s.string() }, { description: "{uri} is not a folder" }),
  "read-only": ReadOnly,
  paired: s.object({}, { description: "These folders are synchronized already" }),
  overlap: s.object({}, { description: "One of these folders is inside the other" }),
  loop: s.object(
    {},
    {
      description:
        "With the folders synchronized already, a folder would be copied into itself without end",
    },
  ),
  readers: s.object(
    {},
    {
      description:
        "Not everyone who may read one of these folders may read the other: the copies would show them its files",
    },
  ),
};
const PAIR_GONE = {
  "no-pair": s.object({}, { description: "There is no such pair" }),
  "read-only": ReadOnly,
};

/** Pairs two folders: each gets the files of the other, and their changes from then on. */
export const PairFolders = command("pair", {
  title: "Synchronize Two Folders",
  description:
    "Pairs two folders, on any storages, and keeps their files the same from then on, both ways. Files with the same path and different contents are left as they are, to be chosen from.",
  categories: ["Sharing"],
  tags: ["sync.manage", SENDS_OUT],
  keywords: ["mirror", "backup", "copy", "replicate", "synchronise"],
  access: "write",
  expose: ["agent", "mcp"],
  input: s.strict({
    a: s.string({ description: "The first folder, by its URI" }),
    b: s.string({ description: "The second folder, by its URI" }),
    create: s.optional(s.boolean({ description: "Make the second folder when it is missing" })),
    show: s.optional(
      s.boolean({ description: "Open the synchronized folders in the caller's page" }),
    ),
  }),
  output: s.object({ pair: PairInfo }),
  errors: PAIRING,
});

/** Asks which folder to pair a folder with, then pairs them. */
export const PairWith = command("pair-with", {
  title: "Synchronize With…",
  categories: ["Sharing"],
  tags: ["sync.manage"],
  input: s.strict({ uri: s.string({ description: "The folder, by its URI" }) }),
  output: s.union([s.object({ pair: PairInfo }), s.object({ cancelled: s.literal(true) })]),
  errors: PAIRING,
});

/** Ends a pair; the files of both folders stay. */
export const UnpairFolders = command("unpair", {
  title: "Stop Synchronizing",
  description: "Stops keeping two folders the same. The files of both stay as they are.",
  categories: ["Sharing"],
  tags: ["sync.manage"],
  keywords: ["disconnect", "mirror", "synchronise"],
  access: "write",
  expose: ["agent", "mcp"],
  input: s.strict({
    id: s.string({ description: "The pair's id, as `list` names it" }),
    confirm: s.optional(
      s.boolean({
        description: "false: does not ask once more, for an agent whose call was approved already",
      }),
    ),
  }),
  output: s.union([
    s.object({ a: Folder, b: Folder }),
    s.object({ cancelled: s.literal(true, { description: "The person kept it" }) }),
  ]),
  errors: {
    ...PAIR_GONE,
    "nobody-to-ask": s.object(
      {},
      {
        description:
          "Nobody is there to ask: open the application's page, or pass confirm: false once the person agreed",
      },
    ),
  },
});

/** The pairs whose folders the caller may both read. */
export const ListPairs = command("list", {
  title: "List Synchronized Folders",
  description: "Lists the folders kept the same, and where their synchronization stands.",
  categories: ["Sharing"],
  tags: ["sync.read"],
  keywords: ["mirror", "status", "conflicts", "synchronise"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ pairs: s.array(PairInfo) }),
});

/** Looks at both folders now, whole. */
export const SyncNow = command("sync", {
  title: "Synchronize Now",
  description:
    "Looks at every file of synchronized folders now, and copies what differs. The rest is done in the background: `list` tells where it stands.",
  categories: ["Sharing"],
  tags: ["sync.write", SENDS_OUT],
  keywords: ["check", "verify", "refresh", "synchronise"],
  access: "write",
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: s.optional(
      s.string({ description: "A synchronized folder, or what is in it; every pair when absent" }),
    ),
  }),
  output: s.object({ pairs: s.integer({ description: "How many pairs are looked at" }) }),
  errors: { "no-pair": NoPair, "read-only": ReadOnly },
});

/** Settles a file changed in both folders: the version at `uri` replaces the other one, or the
 * other replaces it. */
export const ResolveConflict = command("resolve", {
  title: "Choose a Version",
  description:
    "Settles a file changed in both synchronized folders: the version to keep replaces the other. Read both first, and tell the person how they differ. The copy is made in the background: `list` tells when nothing waits.",
  categories: ["Sharing"],
  // the other version is lost: an agent's call asks its person, even where writes are allowed
  tags: ["sync.write", ASK_FIRST, SENDS_OUT],
  keywords: ["conflict", "both changed", "keep", "synchronise"],
  access: "write",
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: s.string({ description: "The file, in either folder" }),
    keep: s.enum(["this", "other"], {
      description: "this: the version at `uri`; other: the one in the other folder",
    }),
    pair: s.optional(s.string({ description: "The pair's id, when the file is in several" })),
  }),
  output: s.object({
    uri: Uri,
    cancelled: s.optional(s.boolean({ description: "The person said no: nothing changed" })),
  }),
  errors: {
    "no-conflict": s.object(
      { uri: s.string() },
      { description: "{uri} waits for no choice between two versions" },
    ),
    "read-only": ReadOnly,
    "nobody-to-ask": s.object(
      { uri: s.string() },
      { description: "A person must agree before a version of {uri} is replaced" },
    ),
  },
});

/** Settles the files deleted together in one folder: deleted in the other too, or brought back. */
export const SettleDeleted = command("settle-deleted", {
  title: "Settle Deleted Files",
  categories: ["Sharing"],
  tags: ["sync.write"],
  input: s.strict({
    id: s.string({ description: "The pair's id" }),
    do: s.enum(["delete", "restore"], {
      description: "delete: in the other folder too; restore: bring them back from it",
    }),
  }),
  output: s.object({ files: s.integer() }),
  errors: PAIR_GONE,
});

/** Opens the caller's Synchronized Folders view. */
export const ShowPairs = command("show", {
  title: "Synchronized Folders",
  categories: ["Sharing"],
  tags: ["sync", "sharing"],
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string() }),
});

export const PAIRS_TYPE = key("pairs");
/** A member's own view of the pairs. */
export const pairsView = (user: string) => `folder-sync:${encodeURIComponent(user)}`;

/** A pair was made, moved on, or went. */
export const PairsChanged = change("pairs-changed");

/** One folder of a pair: its mount, by its name (which stays when it is mounted elsewhere), and
 * its path there, without slashes around. */
export interface PairSide {
  mount: string;
  path: string;
}
export interface Pair {
  id: string;
  a: PairSide;
  b: PairSide;
}
/** What is kept of a pair's last look. */
export interface Looked {
  at: number;
  error?: string;
  /** What the members were last told waits for them. */
  told?: string;
}

/** The fragment's own gateway to its server part: the pairs, what their synchronizations know (as
 * webrun-files-rpc), and the clock that starts them. */
export interface PairStoreApi {
  list(): Promise<{ pair: Pair; looked?: Looked }[]>;
  add(pair: Pair): Promise<null>;
  /** Drops a pair with all that is known of it. */
  remove(id: string): Promise<null>;
  looked(id: string, looked: Looked): Promise<null>;
  /** Has the runtime half work in `wait` ms, or sooner when it was to already. */
  wake(wait: number): Promise<null>;
  rpc(method: string, args: unknown[]): Promise<unknown>;
}
export const PairStore = adapter<PairStoreApi>("store");
