// The compare fragment's public contract: the comparison of two versions of a file, and how
// another fragment gives it the versions it keeps.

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
   * refuses what they may not read. */
  read(uri: string, version: string, asked: AskedBy): Promise<Uint8Array | undefined>;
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
  categories: ["Versions"],
  tags: ["versions.compare"],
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
