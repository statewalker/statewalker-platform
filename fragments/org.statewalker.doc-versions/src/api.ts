// The versioned documents fragment's public contract (statewalker/statewalker-root#863, the
// projects ADR's decision 15, last step): a document taken apart into its parts (a .docx or .odt
// into the files of its ZIP archive), each version a commit of those parts in a hidden repository
// of the fragment's instance, never the project's `.git`. Versions are listed, compared part by
// part and reconstructed. Every command names its document by URI; what it reads or writes is the
// caller's to reach there. In the fragment declaration API (ADR fragment-declaration-api,
// statewalker/statewalker-root#1009, amended by #1020): each command's title, input, output and
// errors in core.sdk's schema API, plain JSON Schema as they are; every key built by
// `declare(ID)`.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.doc-versions";
const { command, adapter, key } = declare(ID);

// ---- formats: how a document is taken apart and put back together. A fragment adds one by
// providing `DocumentFormat` at the resource level for its MIME types or extensions; the
// resource's provider of the highest priority takes it.

/** A document's parts, by their path in it ("word/document.xml"). */
export type Parts = Record<string, Uint8Array>;

export interface DocumentFormatApi {
  /** The format's id ("ooxml", "odf"). */
  id: string;
  title: string;
  /** The document's parts; throws when the bytes are not a document of this format. */
  decompose(bytes: Uint8Array): Promise<Parts>;
  /** The document the parts make, as the format's readers expect it. */
  reconstruct(parts: Parts): Promise<Uint8Array>;
}
export const DocumentFormat = adapter<DocumentFormatApi>("format");

// ---- the server part: the versions' storage, the instance's own `sqlite` FilesApi served as the
// webrun-files-rpc protocol. Only the fragment's own runtime half reaches it (src/documents.ts),
// acting as the runtime; the server part is checked against this (`ServerOf<VersionsServerApi>`).

/** The server part's methods, as the runtime half calls them. */
export interface VersionsServerApi {
  /** Calls the storage's webrun-files-rpc method `method` with `args`; its answer. */
  rpc(method: string, args: unknown[]): Promise<unknown>;
}

// ---- versions

/** The most versions one call lists. */
export const MAX_VERSIONS = 1000;

const VersionSchema = s.object({
  id: s.string(),
  /** 1 for the first version. */
  number: s.number(),
  message: s.string(),
  /** The name a member gave it; a named version is never dropped. */
  name: s.optional(s.string()),
  /** How it came to be: a member saved it, the file changed (`auto`), it is the state a restore
   * replaced (`before`) or put back (`restored`), of the version `of`. */
  kind: s.enum(["saved", "auto", "before", "restored"]),
  of: s.optional(s.number()),
  /** Who saved it: a member's name, or `auto` for a version the change stream took. */
  author: s.string(),
  /** When (ms). */
  at: s.number(),
});
/** A version of a document: a commit of its parts in the hidden repository. */
export type Version = Infer<typeof VersionSchema>;

const PartInfoSchema = s.object({ path: s.string(), size: s.number(), id: s.string() });
/** A part of a version (or of the document as it is now): its path, size and blob id. */
export type PartInfo = Infer<typeof PartInfoSchema>;

const PartChangeSchema = s.object({
  path: s.string(),
  change: s.enum(["added", "removed", "modified"]),
  /** Its size in the older version (absent when added). */
  before: s.optional(s.number()),
  /** Its size in the newer one (absent when removed). */
  after: s.optional(s.number()),
});
/** How a part differs between two versions. */
export type PartChange = Infer<typeof PartChangeSchema>;

const uri = s.string({
  pattern: /^resource:\/\/[^/]+\/./,
  description: "The document's URI (resource://<project>/<path>.docx)",
});
const version = (text = "A version's id") => s.string({ minLength: 1, description: text });
const tools = { expose: ["agent", "mcp"] as const };

// ---- the errors: each command declares those it may end with (`fail`), its message the
// description (`{field}` from the data), translated as `error.<code>`

const errors = {
  "no-format": s.object({ name: s.string() }, { description: "No document format takes {name}" }),
  "no-file": s.object({ uri: s.string() }, { description: "No file {uri}" }),
  "not-a-document": s.object(
    { name: s.string(), reason: s.string() },
    { description: "{name} cannot be taken apart: {reason}" },
  ),
  "unknown-version": s.object(
    { id: s.string(), name: s.string() },
    { description: 'No version "{id}" of {name}' },
  ),
  "bad-target": s.object(
    { to: s.string() },
    {
      description:
        "A target is a plain path beside the document or a URI in its own project (no `..`, `.`, `\\` or empty segment): {to}",
    },
  ),
  exists: s.object({ uri: s.string() }, { description: "{uri} exists" }),
  unreadable: s.object(
    { name: s.string() },
    {
      description:
        "{name} as it is now cannot be taken apart, so it cannot be saved before a restore: keep a copy of it, then remove it, and restore",
    },
  ),
  busy: s.object(
    { name: s.string() },
    { description: "{name} kept changing while it was restored: it is left as it is, try again" },
  ),
  "no-selection": s.object({}, { description: "Select a document first" }),
};
const pick = <K extends keyof typeof errors>(...codes: K[]) =>
  Object.fromEntries(codes.map((code) => [code, errors[code]])) as Pick<typeof errors, K>;

/** The longest name of a version. */
export const MAX_NAME = 200;
const name = (description: string) => s.string({ maxLength: MAX_NAME, description });

/** Records the document as it is now as a new version; `taken` false when its parts are the
 * newest version's already (its id), which `name` then names. */
export const SaveVersion = command("save", {
  title: "Versions: Save a Version",
  description: "Keeps an Office document as it is now as a new version.",
  categories: ["Versions"],
  tags: ["versions.keep"],
  keywords: ["snapshot", "backup", "word", "excel", "powerpoint"],
  ...tools,
  input: {
    uri,
    message: s.optional(s.string({ description: "What changed" })),
    name: s.optional(name("A name for this version, which keeps it for good")),
  },
  output: s.object({ id: s.string(), taken: s.boolean(), number: s.number() }),
  errors: pick("no-format", "no-file", "not-a-document"),
});
/** Names a version, or takes its name away (an empty one). A named version is never dropped. */
export const NameVersion = command("name", {
  title: "Versions: Name a Version",
  description:
    "Gives a version of an Office document a name, or takes it away. A named version is never dropped.",
  categories: ["Versions"],
  tags: ["versions.keep"],
  keywords: ["label", "tag"],
  ...tools,
  input: { uri, id: version(), name: name("Its name; empty to take the name away") },
  output: s.object({ id: s.string(), number: s.number() }),
  errors: pick("no-format", "unknown-version"),
});
/** The document's versions, the newest first; `changed`: the file differs from the newest;
 * `unreadable`: there is a file, and it cannot be taken apart now. */
export const ListVersions = command("versions", {
  title: "Versions: List",
  description: "Lists the kept versions of an Office document, the newest first.",
  categories: ["Versions"],
  tags: ["versions.inspect"],
  keywords: ["history", "word", "excel", "powerpoint"],
  access: "read",
  ...tools,
  input: {
    uri,
    max: s.optional(
      s.integer({
        minimum: 1,
        maximum: MAX_VERSIONS,
        description: `How many to list, the newest first (1 to ${MAX_VERSIONS})`,
      }),
    ),
  },
  output: s.object({
    versions: s.array(VersionSchema),
    changed: s.boolean(),
    unreadable: s.optional(s.boolean()),
  }),
  errors: pick("no-format"),
});
/** A version's parts (the file as it is now without `id`). */
export const ListParts = command("parts", {
  title: "Versions: Parts",
  description: "Lists the parts inside a version of an Office document.",
  categories: ["Versions"],
  tags: ["versions.inspect"],
  keywords: ["xml", "word", "excel", "powerpoint"],
  access: "read",
  ...tools,
  input: { uri, id: s.optional(version("A version's id (the file as it is now if none)")) },
  output: s.object({ parts: s.array(PartInfoSchema) }),
  errors: pick("no-format", "no-file", "not-a-document", "unknown-version"),
});
/** How two versions differ part by part (`to` absent: the file as it is now); `path` adds that
 * part's change as unified diff text (an XML part a tag per line). */
export const CompareVersions = command("compare", {
  title: "Versions: Compare",
  description: "Tells how two versions of an Office document differ, part by part.",
  categories: ["Versions"],
  tags: ["versions.compare"],
  keywords: ["diff", "changes", "word", "excel", "powerpoint"],
  access: "read",
  ...tools,
  input: {
    uri,
    from: version("The older version's id"),
    to: s.optional(version("The newer version's id (the file as it is now if none)")),
    path: s.optional(s.string({ minLength: 1, description: "A part's path (word/document.xml)" })),
  },
  output: s.object({ changes: s.array(PartChangeSchema), diff: s.optional(s.string()) }),
  errors: pick("no-format", "no-file", "not-a-document", "unknown-version"),
});
/** Rebuilds a version as a document at `to` (beside the document by default); a file there is
 * not overwritten. */
export const ReconstructVersion = command("reconstruct", {
  title: "Versions: Reconstruct",
  description:
    "Makes a new document from an old version of an Office document, beside the present one.",
  categories: ["Versions"],
  tags: ["versions.restore"],
  keywords: ["recover", "export", "copy"],
  ...tools,
  input: {
    uri,
    id: version(),
    to: s.optional(
      s.string({
        description: "Where to write it: a path beside the document or a URI in its project",
      }),
    ),
  },
  output: s.object({ uri: s.string() }),
  errors: pick("no-format", "unknown-version", "bad-target", "exists"),
});
/** A version rebuilt as a document: its name and bytes (base64), which a page saves. */
export const DownloadVersion = command("download", {
  title: "Versions: Download",
  access: "read",
  input: { uri, id: version() },
  output: s.object({ name: s.string(), base64: s.string() }),
  errors: pick("no-format", "unknown-version"),
});
/** Puts the document back as a version holds it; `before` is the version saved of the state it
 * replaced (restore it to undo). */
export const RestoreVersion = command("restore", {
  title: "Versions: Restore",
  description: "Puts an Office document back as it was in an old version.",
  categories: ["Versions"],
  tags: ["versions.restore"],
  keywords: ["undo", "revert", "rollback"],
  ...tools,
  input: { uri, id: version() },
  output: s.object({ before: s.string(), id: s.string() }),
  errors: pick("no-format", "unknown-version", "unreadable", "busy"),
});

// ---- the versions view: a member's (`params.user`), per document (`params.uri`); its data is
// filled as that member (their path rules), by the Show command and by each of its actions.

/** The versions view's component (the client half's). */
export const VERSIONS_PANEL = "DocVersionsPanel";
export const VERSIONS_TYPE = key("versions");
export const VERSIONS_VIEW_PREFIX = "doc-versions-";
/** A member's versions view of a document. */
export const versionsView = (user: string, uri: string) =>
  `${VERSIONS_VIEW_PREFIX}${user ? `${encodeURIComponent(user)}-` : ""}${encodeURIComponent(uri)}`;

/** Opens the caller's versions view of a document (the selected file by default). */
export const ShowVersions = command("show", {
  title: "Versions…",
  access: "read",
  input: { uri: s.optional(uri) },
  output: s.object({ surfaceId: s.string() }),
  errors: pick("no-format", "no-selection"),
});
/** Reads the caller's open versions view of a document again, as them: its panel asks, once it is
 * there and after each change. A command, as a member who may only read runs no view's action. */
export const RefreshVersions = command("refresh", {
  title: "Versions: Refresh",
  access: "read",
  input: { uri },
  output: s.object({}),
});
/** Opens the caller's comparison of the version `from` with the version `to` (none: the document
 * as it is now), side by side. */
export const ShowBeside = command("beside", {
  title: "Versions: Compare side by side",
  access: "read",
  input: {
    uri,
    from: version(),
    to: s.optional(version()),
    page: s.optional(
      s.string({ description: "The page that asks: the comparison comes to the front there" }),
    ),
  },
  output: s.object({}),
  errors: pick("no-format", "unknown-version"),
});
