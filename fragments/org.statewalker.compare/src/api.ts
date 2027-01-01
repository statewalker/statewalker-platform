// The compare fragment's public contract: the comparison of two versions of a file, that of two or
// three folders, and how another fragment gives it the versions it keeps.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import type { AskedBy } from "@statewalker/system.files/api";

export const ID = "org.statewalker.compare";
const { command, adapter, key } = declare(ID);

const SideSchema = s.object({
  uri: s.string({
    pattern: /^resource:\/\/[^/]+\/./,
    description: "The file's URI (resource://<project>/<path>)",
  }),
  /** Who keeps the version, and which one it is: without them, the file as it is now. */
  source: s.optional(s.string({ description: "The id of the source that keeps the version" })),
  version: s.optional(s.string({ description: "The version, as its source names it" })),
  /** What the reader is told it is ("Version 2"). */
  label: s.optional(s.string({ description: "The side's name, shown above it" })),
});
/** One side of a comparison: a file as it is now, or a version of it that a source keeps. */
export type Side = Infer<typeof SideSchema>;

/** Keeps versions of files. A fragment provides one at the workspace level:
 *
 *   provide(VersionSource, { level: "workspace", create: (ws) => ({ id: ID, read: … }) })
 */
export interface VersionSourceApi {
  /** The id a `Side` names it by: its fragment's. */
  id: string;
  /** The bytes of `uri` in `version`, for whoever asks: undefined when it had no such file. It
   * refuses what they may not read. `agent` names the agent that asks for its member, if one does. */
  read(
    uri: string,
    version: string,
    asked: AskedBy & { agent?: string },
  ): Promise<Uint8Array | undefined>;
}
export const VersionSource = adapter<VersionSourceApi>("version-source");

const errors = {
  "unknown-source": s.object(
    { source: s.string() },
    { description: 'Nothing here keeps versions as "{source}"' },
  ),
  /** What the source answered instead of the version (one it no longer keeps). */
  unreadable: s.object(
    { reason: s.string() },
    { description: "The version cannot be read: {reason}" },
  ),
};

/** Opens the caller's comparison of two versions, the older one first. */
export const Compare = command("show", {
  title: "Compare",
  categories: ["Files"],
  tags: ["versions"],
  access: "read",
  input: {
    before: SideSchema,
    after: SideSchema,
    page: s.optional(
      s.string({ description: "The page that asks: the comparison comes to the front there" }),
    ),
  },
  output: s.object({ surfaceId: s.string() }),
  errors,
});

/** The longest text one side gives. */
export const MAX_TEXT = 2_000_000;

const SideTextSchema = s.object({
  kind: s.enum(["text", "document", "absent", "binary", "too-large"]),
  text: s.optional(s.string()),
  /** What a text file is written in, when it is not UTF-8. */
  encoding: s.optional(s.enum(["windows-1252"])),
});
export type SideText = Infer<typeof SideTextSchema>;

/** One side as text: an Office document's text, a line per paragraph or cell; no `text` when
 * there is none to compare, and `kind` says why. */
export const ReadSide = command("read", {
  title: "Compare: Read a Version",
  description: "Reads one version of a document as text, to compare it with another.",
  categories: ["Files"],
  tags: ["versions.read"],
  keywords: ["diff", "document", "text"],
  access: "read",
  expose: ["agent", "mcp"],
  input: { side: SideSchema },
  output: SideTextSchema,
  errors,
});

/** The comparison's component (the client half's) and its view, one per member and pair. */
export const COMPARISON = "FileComparison";
export const COMPARISON_TYPE = key("comparison");

// ---- folders ----

const FolderUri = (what: string) => s.string({ pattern: /^resource:\/\/[^/]+/, description: what });
/** The folders of a comparison: two versions, and what both come from. */
const FoldersInput = {
  left: FolderUri("The first folder, by its URI (resource://<project>/<path>)"),
  right: FolderUri("The second folder, by its URI"),
  base: s.optional(
    FolderUri("The version both come from, by its URI; the second folder when absent"),
  ),
};
/** Two versions of a folder, and the base they come from (the right one when absent). */
export interface Folders {
  left: string;
  right: string;
  base?: string;
}

const NotAFolder = s.object({ uri: s.string() }, { description: "{uri} is not a folder" });
const TooManyFiles = s.object(
  { most: s.integer() },
  { description: "There are more than {most} files to compare. Compare folders inside these" },
);

/** What became of a file of the base on one side, and on both together. */
export const SIDE_STATES = ["same", "changed", "new", "deleted"] as const;
export const FILE_STATES = [...SIDE_STATES, "conflict"] as const;

const ComparedFile = s.object({
  path: s.string({ description: "The file's path in the folders" }),
  state: s.optional(
    s.enum(FILE_STATES, {
      description:
        "conflict: both sides changed it, and git could not merge them. Absent: not compared yet",
    }),
  ),
  left: s.optional(s.enum(SIDE_STATES, { description: "In the first folder, since the base" })),
  right: s.optional(s.enum(SIDE_STATES, { description: "In the second folder, since the base" })),
  merges: s.optional(
    s.boolean({ description: "Both sides changed it in different places: git would merge it" }),
  ),
  error: s.optional(s.string({ description: "Why it could not be compared" })),
});
export type ComparedFile = Infer<typeof ComparedFile>;

/** The most paths one `CompareFolders` takes. */
export const MAX_PATHS = 200;

/** Compares folders file by file. It answers after a few seconds at most: files whose bytes it had
 * no time to read have no `state`, and are asked about again by their `paths`. */
export const CompareFolders = command("folders", {
  title: "Compare Folders: List the Files",
  description:
    "Compares two versions of a folder, and the version both come from when there is one: tells which files are changed, new, deleted or in conflict.",
  categories: ["Files"],
  tags: ["versions.read"],
  keywords: ["diff", "three-way", "merge", "folder", "directory"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({
    ...FoldersInput,
    paths: s.optional(
      s.array(s.string(), {
        maxItems: MAX_PATHS,
        description: "These files alone, by their paths",
      }),
    ),
    all: s.optional(s.boolean({ description: "Name the files that are the same too" })),
  }),
  output: s.object({
    files: s.array(ComparedFile),
    same: s.integer({ description: "How many files are the same everywhere" }),
    ignored: s.integer({
      description: "Files left out: one folder alone has them, and its .gitignore names them",
    }),
  }),
  errors: { "not-a-folder": NotAFolder, "too-many": TooManyFiles },
});

/** Opens the caller's comparison of two folders, or of three. */
export const ShowFolders = command("show-folders", {
  title: "Compare Folders",
  categories: ["Files"],
  tags: ["versions"],
  access: "read",
  input: s.strict({
    ...FoldersInput,
    page: s.optional(
      s.string({ description: "The page that asks: the comparison comes to the front there" }),
    ),
  }),
  output: s.object({ surfaceId: s.string() }),
  errors: { "not-a-folder": NotAFolder },
});

/** Asks which folder to compare a folder with, and which one both come from, then compares them. */
export const CompareWith = command("compare-with", {
  title: "Compare With…",
  categories: ["Files"],
  tags: ["versions"],
  access: "read",
  input: s.strict({ uri: s.string({ description: "The folder, by its URI" }) }),
  output: s.union([s.object({ surfaceId: s.string() }), s.object({ cancelled: s.literal(true) })]),
  errors: { "not-a-folder": NotAFolder },
});

/** The folders' component (the client half's) and its view, one per member and set of folders. */
export const FOLDERS = "FolderComparison";
export const FOLDERS_TYPE = key("folders");
