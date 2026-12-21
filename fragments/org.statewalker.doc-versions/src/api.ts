// The versioned documents fragment's public contract (statewalker/statewalker-root#863, the
// projects ADR's decision 15, last step): a document taken apart into its parts (a .docx or .odt
// into the files of its ZIP archive), each version a commit of those parts in a hidden repository
// of the fragment's instance, never the project's `.git`. Versions are listed, compared part by
// part and reconstructed. Every command names its document by URI; what it reads or writes is the
// caller's to reach there. In the fragment declaration API (ADR fragment-declaration-api,
// statewalker/statewalker-root#1009): each command's title, input, output and errors in Valibot,
// plain JSON Schema at run time.

import { adapterToken, commandToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "org.statewalker.doc-versions";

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
export const DocumentFormat = adapterToken<DocumentFormatApi>(`${ID}/format`);

// ---- versions

/** The most versions one call lists. */
export const MAX_VERSIONS = 1000;

const VersionSchema = v.object({
  id: v.string(),
  /** 1 for the first version. */
  number: v.number(),
  message: v.string(),
  /** Who saved it: a member's name, or `auto` for a version the change stream took. */
  author: v.string(),
  /** When (ms). */
  at: v.number(),
});
/** A version of a document: a commit of its parts in the hidden repository. */
export type Version = v.InferOutput<typeof VersionSchema>;

const PartInfoSchema = v.object({ path: v.string(), size: v.number(), id: v.string() });
/** A part of a version (or of the document as it is now): its path, size and blob id. */
export type PartInfo = v.InferOutput<typeof PartInfoSchema>;

const PartChangeSchema = v.object({
  path: v.string(),
  change: v.picklist(["added", "removed", "modified"]),
  /** Its size in the older version (absent when added). */
  before: v.optional(v.number()),
  /** Its size in the newer one (absent when removed). */
  after: v.optional(v.number()),
});
/** How a part differs between two versions. */
export type PartChange = v.InferOutput<typeof PartChangeSchema>;

const uri = v.pipe(
  v.string(),
  v.regex(/^resource:\/\/[^/]+\/./),
  v.description("The document's URI (resource://<project>/<path>.docx)"),
);
const version = (text = "A version's id") =>
  v.pipe(v.string(), v.minLength(1), v.description(text));
const tools = { expose: ["agent", "mcp"] as const };

// ---- the errors: each command declares those it may end with (`fail`), its message the
// description (`{field}` from the data), translated as `error.<code>`

const errors = {
  "no-format": json(
    v.pipe(v.object({ name: v.string() }), v.description("No document format takes {name}")),
  ),
  "no-file": json(v.pipe(v.object({ uri: v.string() }), v.description("No file {uri}"))),
  "not-a-document": json(
    v.pipe(
      v.object({ name: v.string(), reason: v.string() }),
      v.description("{name} cannot be taken apart: {reason}"),
    ),
  ),
  "unknown-version": json(
    v.pipe(
      v.object({ id: v.string(), name: v.string() }),
      v.description('No version "{id}" of {name}'),
    ),
  ),
  "bad-target": json(
    v.pipe(
      v.object({ to: v.string() }),
      v.description(
        "A target is a plain path beside the document or a URI in its own project (no `..`, `.`, `\\` or empty segment): {to}",
      ),
    ),
  ),
  exists: json(v.pipe(v.object({ uri: v.string() }), v.description("{uri} exists"))),
  unreadable: json(
    v.pipe(
      v.object({ name: v.string() }),
      v.description(
        "{name} as it is now cannot be taken apart, so it cannot be saved before a restore: keep a copy of it, then remove it, and restore",
      ),
    ),
  ),
  busy: json(
    v.pipe(
      v.object({ name: v.string() }),
      v.description("{name} kept changing while it was restored: it is left as it is, try again"),
    ),
  ),
  "no-selection": json(v.pipe(v.object({}), v.description("Select a document first"))),
};
const pick = <K extends keyof typeof errors>(...codes: K[]) =>
  Object.fromEntries(codes.map((code) => [code, errors[code]])) as Pick<typeof errors, K>;

/** Records the document as it is now as a new version; `taken` false when its parts are the
 * newest version's already (its id). */
export const SaveVersion = commandToken(`${ID}/save`, {
  title: "Versions: Save a Version",
  ...tools,
  input: json(
    v.strictObject({ uri, message: v.optional(v.pipe(v.string(), v.description("What changed"))) }),
  ),
  output: json(v.object({ id: v.string(), taken: v.boolean(), number: v.number() })),
  errors: pick("no-format", "no-file", "not-a-document"),
});
/** The document's versions, the newest first; `changed`: the file differs from the newest. */
export const ListVersions = commandToken(`${ID}/versions`, {
  title: "Versions: List",
  access: "read",
  ...tools,
  input: json(
    v.strictObject({
      uri,
      max: v.optional(
        v.pipe(
          v.number(),
          v.integer(),
          v.minValue(1),
          v.maxValue(MAX_VERSIONS),
          v.description(`How many to list, the newest first (1 to ${MAX_VERSIONS})`),
        ),
      ),
    }),
  ),
  output: json(v.object({ versions: v.array(VersionSchema), changed: v.boolean() })),
  errors: pick("no-format"),
});
/** A version's parts (the file as it is now without `id`). */
export const ListParts = commandToken(`${ID}/parts`, {
  title: "Versions: Parts",
  access: "read",
  ...tools,
  input: json(
    v.strictObject({
      uri,
      id: v.optional(version("A version's id (the file as it is now if none)")),
    }),
  ),
  output: json(v.object({ parts: v.array(PartInfoSchema) })),
  errors: pick("no-format", "no-file", "not-a-document", "unknown-version"),
});
/** How two versions differ part by part (`to` absent: the file as it is now); `path` adds that
 * part's change as unified diff text (an XML part a tag per line). */
export const CompareVersions = commandToken(`${ID}/compare`, {
  title: "Versions: Compare",
  access: "read",
  ...tools,
  input: json(
    v.strictObject({
      uri,
      from: version("The older version's id"),
      to: v.optional(version("The newer version's id (the file as it is now if none)")),
      path: v.optional(
        v.pipe(v.string(), v.minLength(1), v.description("A part's path (word/document.xml)")),
      ),
    }),
  ),
  output: json(v.object({ changes: v.array(PartChangeSchema), diff: v.optional(v.string()) })),
  errors: pick("no-format", "no-file", "not-a-document", "unknown-version"),
});
/** Rebuilds a version as a document at `to` (beside the document by default); a file there is
 * not overwritten. */
export const ReconstructVersion = commandToken(`${ID}/reconstruct`, {
  title: "Versions: Reconstruct",
  ...tools,
  input: json(
    v.strictObject({
      uri,
      id: version(),
      to: v.optional(
        v.pipe(
          v.string(),
          v.description("Where to write it: a path beside the document or a URI in its project"),
        ),
      ),
    }),
  ),
  output: json(v.object({ uri: v.string() })),
  errors: pick("no-format", "unknown-version", "bad-target", "exists"),
});
/** A version rebuilt as a document: its name and bytes (base64), which a page saves. */
export const DownloadVersion = commandToken(`${ID}/download`, {
  title: "Versions: Download",
  access: "read",
  input: json(v.strictObject({ uri, id: version() })),
  output: json(v.object({ name: v.string(), base64: v.string() })),
  errors: pick("no-format", "unknown-version"),
});
/** Puts the document back as a version holds it; `before` is the version saved of the state it
 * replaced (restore it to undo). */
export const RestoreVersion = commandToken(`${ID}/restore`, {
  title: "Versions: Restore",
  ...tools,
  input: json(v.strictObject({ uri, id: version() })),
  output: json(v.object({ before: v.string(), id: v.string() })),
  errors: pick("no-format", "unknown-version", "unreadable", "busy"),
});

// ---- the versions view: a member's (`params.user`), per document (`params.uri`); its data is
// filled as that member (their path rules), by the Show command and by each of its actions.

/** The versions view's component (the client half's). */
export const VERSIONS_PANEL = "DocVersionsPanel";
export const VERSIONS_TYPE = `${ID}/versions`;
export const VERSIONS_VIEW_PREFIX = "doc-versions-";
/** A member's versions view of a document. */
export const versionsView = (user: string, uri: string) =>
  `${VERSIONS_VIEW_PREFIX}${user ? `${encodeURIComponent(user)}-` : ""}${encodeURIComponent(uri)}`;

/** Opens the caller's versions view of a document (the selected file by default). */
export const ShowVersions = commandToken(`${ID}/show`, {
  title: "Versions…",
  access: "read",
  input: json(v.strictObject({ uri: v.optional(uri) })),
  output: json(v.object({ surfaceId: v.string() })),
  errors: pick("no-format", "no-selection"),
});
