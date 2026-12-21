// The files fragment's public contract: what other fragments (and the page) may import from it.
// Types and tokens only; no implementation (test/architecture.test.ts holds every fragment to it).
// Its commands are declared in the fragment declaration API (ADR fragment-declaration-api,
// statewalker/statewalker-root#1009): each token says its title, its input, its output and the
// errors a caller can act on, in Valibot (plain JSON Schema at run time). An error's description
// is its English message, `{field}` filled from its data; other languages say it as
// `error.<code>` (the `./l10n` sidecar). One code means one message across every command.

import type { CommandToken, FilesSpec, ProjectData } from "@statewalker/core.kernel";
import { adapterToken, commandToken, type Rendition, viewToken } from "@statewalker/core.kernel";
import type { FilesApi } from "@statewalker/webrun-files";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export type { FilesSpec };

export const ID = "system.files";

/** The page component of a text editor (client.ts, on CodeMirror): `text` is bound to the view
 * object's draft field, `uri` names the file (its language). Mod-S runs the object's `save`. */
export const CODE_EDITOR = "CodeEditor";

export interface CodeEditorProps {
  text: string;
  uri: string;
}

/** A project's storage, as a real FilesApi (each call travels to the files fragment's instance). */
export interface ProjectFiles {
  readonly files: FilesApi;
  readonly spec: FilesSpec;
  /** The project's files as resource URIs (the first 500; dot paths skipped). */
  list(): Promise<string[]>;
  /** The project's FilesApi as `caller` (a token, an agent's too) may reach it: a hidden path is
   * missing, a write where they may not write is refused (the runtime's 403); a folder's copy
   * takes only what they see, and a folder holding an entry they may not change is neither moved
   * nor removed (statewalker/statewalker-root#940). */
  as(caller: string): FilesApi;
}

/** One resource's content, read and written through its project's FilesApi. */
export interface FileContent {
  readonly files: FilesApi;
  /** The resource's path in `files` ("/docs/a.md"). */
  readonly path: string;
  text(): Promise<string | undefined>;
  bytes(): Promise<Uint8Array | undefined>;
  /** Writes, then marks the resource changed: every view derived from it recomputes. */
  write(content: string | Uint8Array): Promise<void>;
  remove(): Promise<boolean>;
  exists(): Promise<boolean>;
}

export const ProjectFiles = adapterToken<ProjectFiles>(`${ID}/project`);

/** resource+text://… : a text file's content as a string, typed by the file's MIME type. Views
 * and editors that work on text read it, not the bytes: a fragment that gives another kind of
 * file a text view makes it readable by all of them (statewalker-root#705). */
export const Text = viewToken<Rendition & { body: string }>("text");
export const FileContent = adapterToken<FileContent>(`${ID}/content`);

// ---- the schemas the tokens share -----------------------------------------------------------

const described = <S extends v.GenericSchema>(schema: S, description: string) =>
  v.pipe(schema, v.description(description));

/** A resource's URI, as a command's argument. */
const Uri = described(v.string(), "A resource URI: resource://<project>/<path>");
const Uris = described(v.array(v.string()), "Resource URIs: resource://<project>/<path>");
const Count = v.pipe(v.number(), v.integer(), v.minValue(0));
const Shown = v.object({ surfaceId: v.string() });
const Cancelled = v.object({ cancelled: v.literal(true) });
const Done = v.object({ done: v.array(v.string()) });
const Clipboard = v.object({ clipboard: v.array(v.string()) });
const AtUri = v.object({ uri: v.string() });
const Names = v.object({ projects: v.array(v.string()) });
/** An optional argument, described. */
const optional = <S extends v.GenericSchema>(schema: S, description: string) =>
  v.optional(described(schema, description));
/** The entry a command acts on; the selection's when absent. */
const Target = (what = "The file or folder; the selection's when absent") =>
  optional(v.string(), what);

/** An error's data and its English message. */
const error = <S extends v.ObjectEntries>(entries: S, message: string) =>
  json(described(v.object(entries), message));

// the errors, by code: each code one message wherever it is declared
const BadUri = error({ uri: v.string() }, "Not a resource URI of this workspace: {uri}");
const StorageUnavailable = error(
  { storage: v.string() },
  "This storage is kept by a browser ({storage}): open the app there",
);
/** A dialog with no page to show it (the workbench's "unavailable"): a caller with no page passes
 * the answer as an argument. */
const Unavailable = error({ title: v.string() }, 'unavailable: no page to ask "{title}"');
const NotFound = error({ uri: v.string() }, "No {uri}");
const NotAFile = error({ uri: v.string() }, "Not a file: {uri}");
const NotAFolder = error({ uri: v.string() }, "{uri} is not a folder");
const NoSelection = error({}, "Select a file or folder first");
const NoProject = error({}, "No project to create in");
const NotAName = error({ name: v.string() }, 'Not a name: "{name}"');
const Exists = error({ uri: v.string() }, "{uri} exists");
const NotAView = error({ uri: v.string() }, "Not a view URI: {uri}");
const NoEditor = error({ uri: v.string(), mime: v.string() }, "No editor for {uri} ({mime})");
const NotItsEditor = error({ uri: v.string(), editor: v.string() }, "{editor} does not open {uri}");
const MoveRoot = error({ uri: v.string() }, "{uri} is a project's root");
const IntoItself = error({ name: v.string() }, "Cannot put {name} inside itself");
const CannotMove = error({ from: v.string(), to: v.string() }, "Cannot move {from} to {to}");
const CannotCopy = error({ from: v.string(), to: v.string() }, "Cannot copy {from} to {to}");
const NoMount = error({ name: v.string() }, 'No project "{name}"');
const NotAMountPoint = error(
  { mountPoint: v.string() },
  'Not a mount point: "{mountPoint}" (segments like "notes" or "cloud/team"; the first in lower case, digits and "-")',
);
const MountPointTaken = error(
  { mountPoint: v.string(), title: v.string() },
  '"{mountPoint}" is the mount point of {title}',
);

/** What any command that reaches a storage may fail with. */
const storage = { "bad-uri": BadUri, "storage-unavailable": StorageUnavailable } as const;
/** What a command that may ask its person fails with besides. */
const asking = { unavailable: Unavailable } as const;
/** What copying or moving entries may fail with (`transfer`). */
const transferring = {
  ...storage,
  ...asking,
  "not-found": NotFound,
  "not-a-folder": NotAFolder,
  "move-root": MoveRoot,
  "into-itself": IntoItself,
  "cannot-move": CannotMove,
  "cannot-copy": CannotCopy,
} as const;
/** What opening a file in an editor may fail with. */
const opening = {
  ...storage,
  ...asking,
  "no-selection": NoSelection,
  "not-found": NotFound,
  "not-a-view": NotAView,
  "no-editor": NoEditor,
  "not-its-editor": NotItsEditor,
} as const;

/** `token`, its result typed `R`: a kernel type its output schema describes loosely (`R` must
 * fit the schema's type). */
const resultOf =
  <R>() =>
  <A, O, E extends object>(token: CommandToken<A, O, E>) =>
    token as unknown as CommandToken<A, R extends O ? R : never, E>;

export const SaveFile = commandToken(`${ID}/save`, {
  title: "Save",
  input: json(v.strictObject({ uri: Uri, text: described(v.string(), "The file's new text") })),
  output: json(described(v.string(), "What was saved, in words")),
  errors: storage,
});

// ---- the files commands (apps/files' `read`, `write`, `stat`, `list`, `mime-type`): a resource
// by URI, `resource://<project>/<path>`; a project's root is `resource://<project>`.

/** What is at a URI: a file, a folder, or nothing. */
export interface Entry {
  uri: string;
  name: string;
  kind: "file" | "directory";
  size?: number;
  mtime?: number;
  mimeType?: string;
}
const EntrySchema = v.object({
  uri: v.string(),
  name: v.string(),
  kind: v.picklist(["file", "directory"]),
  size: v.optional(Count),
  mtime: v.optional(v.number()),
  mimeType: v.optional(v.string()),
}) satisfies v.GenericSchema<Entry>;

export const ReadFile = commandToken(`${ID}/read`, {
  title: "Read a file",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      uri: Uri,
      encoding: optional(
        v.picklist(["text", "base64"]),
        "text (the default), or the bytes as base64",
      ),
    }),
  ),
  output: json(
    v.object({
      text: v.optional(v.string()),
      base64: v.optional(v.string()),
      mimeType: v.string(),
      size: Count,
      mtime: v.optional(v.number()),
    }),
  ),
  errors: { ...storage, "not-a-file": NotAFile },
});
/** Writes a file (creating its folders): `text`, or bytes as `base64`. */
export const WriteFile = commandToken(`${ID}/write`, {
  title: "Write a file",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      uri: Uri,
      text: optional(v.string(), "The file's text"),
      base64: optional(v.string(), "The file's bytes, as base64 (instead of text)"),
    }),
  ),
  output: json(v.object({ uri: v.string(), size: Count })),
  errors: {
    ...storage,
    "no-content": error(
      { uri: v.string() },
      "Give the text or the bytes (base64) to write to {uri}",
    ),
  },
});
export const StatFile = commandToken(`${ID}/stat`, {
  title: "What is at a URI",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ uri: Uri })),
  output: json(
    v.union([
      v.object({ ...EntrySchema.entries, exists: v.literal(true) }),
      v.object({ uri: v.string(), exists: v.literal(false) }),
    ]),
  ),
  errors: storage,
});
/** A folder's entries; with no `uri`, the projects (each a root folder). */
export const ListFiles = commandToken(`${ID}/list`, {
  title: "List a folder",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ uri: optional(v.string(), "A folder; the projects when absent") })),
  output: json(v.object({ entries: v.array(EntrySchema) })),
  errors: storage,
});
export const MimeType = commandToken(`${ID}/mime-type`, {
  title: "MIME type",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ uri: Uri })),
  output: json(v.object({ mimeType: v.string() })),
  errors: { "bad-uri": BadUri },
});

// ---- the operations on files (apps/files' files commands): run by the explorer's menus and keys,
// the views' buttons, the JSON API and agents alike. A command with no `uri` acts on the
// `FileSelection` (the explorer's, when it is there). One that would ask (a name, a confirmation,
// a clash) takes the answer as an argument too, so a caller with no page never answers a dialog.

/** What to do when the target has an entry of that name: replace it, keep both (a free name),
 * skip it. Asked in a dialog when absent. */
export type OnClash = "replace" | "keep" | "skip";
const OnClashSchema = optional(
  v.picklist(["replace", "keep", "skip"]),
  "When the target has an entry of that name; asked in a dialog when absent",
);
const Transfer = v.strictObject({
  from: described(v.array(v.string()), "The entries' URIs"),
  to: described(v.string(), "The target folder"),
  onClash: OnClashSchema,
});

/** What the person picked, from whoever shows files (the explorer provides it, per workspace).
 * The files commands work without one: they then need their `uri`. */
export interface FileSelectionApi {
  /** The entries picked last (an explorer's or a panel's selection). */
  selection(): Promise<string[]>;
  /** Where new entries go when nothing is picked (a panel's folder), if anywhere. */
  folder(): Promise<string | undefined>;
  /** Shows `uri` to the person (selects it, its folders open); the view's surface id. */
  reveal(uri: string): Promise<string>;
  /** Entries moved (a rename, a mount point changed): what showed `from` follows to `to`. */
  moved(from: string, to: string): Promise<void>;
  /** Entries gone (deleted, unmounted): what showed them forgets them or closes. */
  removed(uris: string[]): Promise<void>;
  /** The mounts changed: list them again. */
  refresh(): Promise<void>;
}
export const FileSelection = adapterToken<FileSelectionApi>(`${ID}/selection`);

// ---- opening --------------------------------------------------------------------------------
const AskedEditor = optional(v.string(), "The editor (its provider id); asked when absent");

/** A file in its default editor (or `editor`, a provider id), revealed in the explorer; a folder
 * is revealed and expanded; a view URI (`resource+<view>://…`) in a read-only viewer of what
 * the view gives, reloaded when its file changes. */
export const OpenResource = commandToken(`${ID}/open`, {
  title: "Open",
  input: json(
    v.strictObject({
      uri: Target("The file, folder or view URI; the selection's when absent"),
      editor: optional(v.string(), "An editor (its provider id); the file's default when absent"),
      reveal: optional(v.boolean(), "false: not revealed in the explorer"),
    }),
  ),
  output: json(Shown),
  errors: opening,
});
/** Picks one of the file's editors in a dialog (or `editor`). */
export const OpenWith = commandToken(`${ID}/open-with`, {
  title: "Open With…",
  input: json(
    v.strictObject({ uri: Target("The file; the selection's when absent"), editor: AskedEditor }),
  ),
  output: json(v.union([Shown, Cancelled])),
  errors: opening,
});
/** Asks for a URI (or takes `path`) and opens it. */
export const OpenFile = commandToken(`${ID}/open-file`, {
  title: "Open File…",
  input: json(
    v.strictObject({ path: optional(v.string(), "The resource URI to open; asked when absent") }),
  ),
  output: json(v.union([Shown, Cancelled])),
  errors: opening,
});
/** The editors that take a file, best first: each fragment declares its own (`provide(…, {
 * view: Editor, mime, extensions, title })`); `name` is its title in the interface language. */
export const EditorsFor = commandToken(`${ID}/editors-for`, {
  title: "Editors for a file",
  access: "read",
  input: json(v.strictObject({ uri: Uri })),
  output: json(
    v.object({
      editors: v.array(
        v.object({ id: v.string(), name: v.string(), source: v.string(), default: v.boolean() }),
      ),
    }),
  ),
  errors: { "bad-uri": BadUri },
});
/** The views a file offers (`resource+<view>://…`), for "Open as…": each opens by its URI. */
export const ViewsOf = commandToken(`${ID}/views-of`, {
  title: "Views of a file",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ uri: Uri })),
  output: json(v.object({ views: v.array(v.string()) })),
  errors: { "bad-uri": BadUri },
});
/** Makes `editor` (asked when absent) the default of the file's extension. */
export const ConfigureDefaultEditor = commandToken(`${ID}/configure-default-editor`, {
  title: "Configure Default Editor…",
  input: json(
    v.strictObject({ uri: Target("The file; the selection's when absent"), editor: AskedEditor }),
  ),
  output: json(v.union([v.object({ pattern: v.string(), editor: v.string() }), Cancelled])),
  errors: {
    ...asking,
    "bad-uri": BadUri,
    "no-selection": NoSelection,
    "not-its-editor": NotItsEditor,
  },
});

// ---- creating, renaming, deleting -----------------------------------------------------------

/** Writes files into the folder at `uri` (a file's: its folder; none: the selection's). The page's
 * Upload item picks them and sends each as base64. */
export const Upload = commandToken(`${ID}/upload`, {
  title: "Upload Files…",
  input: json(
    v.strictObject({
      uri: Target("The folder (a file's: its folder); the selection's when absent"),
      files: described(
        v.array(v.object({ name: v.string(), base64: v.string() })),
        "The files: each its name and its bytes as base64",
      ),
    }),
  ),
  output: json(v.object({ uris: v.array(v.string()) })),
  errors: { ...storage, "no-project": NoProject },
});
/** A file's name and bytes (base64), which the page's Download item saves. */
export const Download = commandToken(`${ID}/download`, {
  title: "Download",
  access: "read",
  input: json(v.strictObject({ uri: Target("The file; the selection's when absent") })),
  output: json(v.object({ name: v.string(), base64: v.string() })),
  errors: { ...storage, "no-selection": NoSelection, "not-a-file": NotAFile },
});
/** What creating an entry may fail with. */
const creating = {
  ...storage,
  ...asking,
  "no-project": NoProject,
  "not-a-name": NotAName,
  exists: Exists,
} as const;
/** In the folder `uri` (or the selection's), named `name` (asked when absent); a file opens. */
export const NewFile = commandToken(`${ID}/new-file`, {
  title: "New File…",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      uri: optional(v.string(), "The folder (resource://<project>/<path>)"),
      name: optional(v.string(), "The file's name; asked in a dialog when absent"),
    }),
  ),
  output: json(v.union([AtUri, Cancelled])),
  errors: { ...creating, "no-editor": NoEditor, "not-its-editor": NotItsEditor },
});
export const NewFolder = commandToken(`${ID}/new-folder`, {
  title: "New Folder…",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      uri: optional(v.string(), "The parent folder (resource://<project>/<path>)"),
      name: optional(v.string(), "The folder's name; asked in a dialog when absent"),
    }),
  ),
  output: json(v.union([AtUri, Cancelled])),
  errors: creating,
});
export const Rename = commandToken(`${ID}/rename`, {
  title: "Rename…",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      uri: Target("The entry; the selection's when absent"),
      name: optional(v.string(), "The new name; asked in a dialog when absent"),
    }),
  ),
  output: json(v.union([AtUri, Cancelled])),
  errors: {
    ...storage,
    ...asking,
    "no-selection": NoSelection,
    "not-a-name": NotAName,
    exists: Exists,
    "cannot-move": CannotMove,
    "rename-root": error({ uri: v.string() }, "A project's root is not renamed"),
  },
});
/** Moves `from` to `to` (into it when `to` is a folder); open editors follow. */
export const Move = commandToken(`${ID}/move`, {
  title: "Move",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({ from: Uri, to: described(v.string(), "The target folder, or the new URI") }),
  ),
  output: json(AtUri),
  errors: {
    ...transferring,
    exists: Exists,
    "not-moved": error({ uri: v.string() }, "{uri} was not moved"),
  },
});
/** Deletes `uri` (or `uris`, or the selection) after a dialog, unless `confirm` is false or the
 * setting "Confirm delete" is off; its open editors close. */
export const Delete = commandToken(`${ID}/delete`, {
  title: "Delete",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      uri: Target("The entry; the selection's when absent"),
      uris: v.optional(Uris),
      confirm: optional(v.boolean(), "false: no dialog (an agent with no page)"),
    }),
  ),
  output: json(v.union([v.object({ deleted: v.array(v.string()) }), Cancelled])),
  errors: {
    ...storage,
    ...asking,
    "no-selection": NoSelection,
    "delete-root": error({ uri: v.string() }, "{uri} is a project's root (Unmount it instead)"),
    "not-deleted": error({ uri: v.string() }, "Cannot delete {uri}"),
  },
});
/** A copy beside it, under a free name ("a copy.md"). */
export const Duplicate = commandToken(`${ID}/duplicate`, {
  title: "Duplicate",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ uri: Target("The entry; the selection's when absent") })),
  output: json(AtUri),
  errors: {
    ...transferring,
    "no-selection": NoSelection,
    "not-duplicated": error({ uri: v.string() }, "{uri} was not duplicated"),
  },
});

// ---- the clipboard, copy-to and move-to ---------------------------------------------------
const Picked = v.strictObject({
  uri: Target("The entry; the selection's when absent"),
  uris: v.optional(Uris),
});
export const Copy = commandToken(`${ID}/copy`, {
  title: "Copy",
  input: json(Picked),
  output: json(Clipboard),
  errors: { "no-selection": NoSelection },
});
export const Cut = commandToken(`${ID}/cut`, {
  title: "Cut",
  input: json(Picked),
  output: json(Clipboard),
  errors: { "no-selection": NoSelection },
});
/** The clipboard into the folder `uri` (or the selection's); a copy into its own folder takes a
 * free name. */
export const Paste = commandToken(`${ID}/paste`, {
  title: "Paste",
  input: json(
    v.strictObject({
      uri: Target("The folder (a file's: its folder); the selection's when absent"),
      onClash: OnClashSchema,
    }),
  ),
  output: json(Done),
  errors: {
    ...transferring,
    "no-project": NoProject,
    "nothing-to-paste": error({}, "Nothing to paste: copy or cut first"),
  },
});
/** Entries into the folder `to`, across projects too; a folder never goes inside itself. */
export const CopyTo = commandToken(`${ID}/copy-to`, {
  title: "Copy to a folder",
  expose: ["agent", "mcp"],
  input: json(Transfer),
  output: json(Done),
  errors: transferring,
});
export const MoveTo = commandToken(`${ID}/move-to`, {
  title: "Move to a folder",
  expose: ["agent", "mcp"],
  input: json(Transfer),
  output: json(Done),
  errors: transferring,
});

/** The URI, as a notification (the page copies it). */
export const CopyPath = commandToken(`${ID}/copy-path`, {
  title: "Copy Path",
  input: json(v.strictObject({ uri: Target("The entry; the selection's when absent") })),
  output: json(AtUri),
  errors: { "no-selection": NoSelection },
});

// ---- storages -------------------------------------------------------------------------------
/** The longest project name a mount takes. */
export const MAX_MOUNT_NAME = 40;
const MountPoint = optional(
  v.string(),
  'Where its files are: resource://<mount point>/… ("notes", "cloud/team")',
);

/** Mounts a storage as the project `name` (its id), shown as `title`, its files at
 * `resource://<mountPoint>/…` (both `name` when absent). */
export const Mount = commandToken(`${ID}/mount`, {
  title: "Mount a project",
  input: json(
    v.strictObject({
      name: described(
        v.pipe(v.string(), v.regex(new RegExp(`^[a-z0-9][a-z0-9-]{0,${MAX_MOUNT_NAME - 1}}$`))),
        `The project's name: a-z, 0-9 and "-" (1 to ${MAX_MOUNT_NAME} characters)`,
      ),
      backend: described(v.string(), 'Its storage\'s backend ("sqlite", "node", "page-opfs", …)'),
      root: optional(v.string(), "The backend's root (a directory, a database)"),
      handle: optional(v.string(), "A picked folder's handle (page-local)"),
      title: optional(v.string(), "Its name for people; `name` when absent"),
      mountPoint: MountPoint,
    }),
  ),
  output: json(Names),
  errors: {
    mounted: error({ name: v.string() }, '"{name}" is mounted'),
    "not-a-mount-point": NotAMountPoint,
    "mount-point-taken": MountPointTaken,
  },
});
/** Renames a mount for people (`title`), or moves it to another mount point: its open editors
 * close, as for a move. */
export const EditMount = commandToken(`${ID}/edit-mount`, {
  title: "Edit Mount",
  input: json(
    v.strictObject({
      name: described(v.string(), "The mount's project name"),
      title: optional(v.string(), "Its new name for people"),
      mountPoint: MountPoint,
    }),
  ),
  output: json(v.object({ name: v.string(), title: v.string(), mountPoint: v.string() })),
  errors: {
    "no-mount": NoMount,
    "not-a-mount-point": NotAMountPoint,
    "mount-point-taken": MountPointTaken,
  },
});
/** Takes a project out of the workspace (its files stay in their storage). */
export const Unmount = commandToken(`${ID}/unmount`, {
  title: "Unmount",
  input: json(
    v.strictObject({
      name: optional(v.string(), "The mount's project name"),
      uri: optional(v.string(), "A resource of the mount (its root, say)"),
      confirm: optional(v.boolean(), "false: no dialog (an agent with no page)"),
    }),
  ),
  output: json(Names),
  errors: { ...asking, "bad-uri": BadUri, "no-mount": NoMount },
});

// ---- the project change stream (statewalker-root#857, ADR projects-natures-builders-and-history 8)

/** One batch of changes: the resources it touched, in order of arrival. `runtime`: written inside
 * the runtime (reported at once); `outside`: seen by the host's watcher or a scan. */
export interface ChangeBatch {
  seq: number;
  origin: "runtime" | "outside";
  uris: string[];
}
const ChangeBatchSchema = v.object({
  seq: Count,
  origin: v.picklist(["runtime", "outside"]),
  uris: v.array(v.string()),
}) satisfies v.GenericSchema<ChangeBatch>;

/** The workspace's change stream. Consumers re-read what changed through the porcelain, as their
 * caller; a stream read for a caller holds only the URIs they see. */
export interface ProjectChangesApi {
  /** Hears each batch as it comes; returns the function that stops it. */
  subscribe(listener: (batch: ChangeBatch) => void, options?: { caller?: string }): () => void;
  /** The batches after `seq` still kept (the last 1000), and the newest seq. */
  since(seq: number, options?: { caller?: string }): { seq: number; batches: ChangeBatch[] };
  /** The seq of the last batch that touched `uri` or anything under it (0: none since the
   * runtime woke): a version to key what is derived from a folder by. */
  version(uri: string): number;
  /** Watches the storage that holds `uri` for changes from outside until the returned function
   * runs (counted: the last close stops it). How: the host's watcher, else a scan. */
  open(uri: string): Promise<{ close(): void; watching: "watcher" | "scan" }>;
}
export const ProjectChanges = adapterToken<ProjectChangesApi>(`${ID}/changes`);

/** The batches after `since` (all those kept when absent) and the newest seq, as the caller sees
 * them. */
export const Changes = commandToken(`${ID}/changes`, {
  title: "Changes",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      since: optional(v.number(), "The seq of the last batch seen; all kept when absent"),
    }),
  ),
  output: json(v.object({ seq: Count, batches: v.array(ChangeBatchSchema) })),
});
/** Watches the storage of `uri` for outside changes (`open: false`: stops this runtime's watch);
 * answers how. */
export const WatchFiles = commandToken(`${ID}/watch`, {
  title: "Watch files",
  access: "read",
  input: json(
    v.strictObject({ uri: Uri, open: optional(v.boolean(), "false: stop this runtime's watch") }),
  ),
  output: json(v.object({ watching: v.picklist(["watcher", "scan", "none"]) })),
  errors: storage,
});

// ---- projects (statewalker-root#857, ADR projects-natures-builders-and-history 2-7, 9-10) -----

/** Where a folder's project configuration is, under the folder. */
export const MANIFEST = ".project/manifest.json";

/** A project as the commands answer it (core.kernel's `ProjectData`): its manifest is what its
 * folder holds, any JSON object. */
const ProjectSchema = v.object({
  uri: v.string(),
  name: v.string(),
  declared: v.boolean(),
  manifest: v.optional(v.record(v.string(), v.unknown())),
  natures: v.array(v.string()),
  missing: v.array(v.string()),
  settings: v.record(v.string(), v.unknown()),
});

/** Every project the caller sees (under `under`, a folder, when given). */
export const Projects = resultOf<{ projects: ProjectData[] }>()(
  commandToken(`${ID}/projects`, {
    title: "Projects",
    access: "read",
    expose: ["agent", "mcp"],
    input: json(v.strictObject({ under: optional(v.string(), "Only projects under this folder") })),
    output: json(v.object({ projects: v.array(ProjectSchema) })),
  }),
);
/** The project holding a resource, if any. */
export const ProjectOf = resultOf<{ project?: ProjectData }>()(
  commandToken(`${ID}/project-of`, {
    title: "Project of a resource",
    access: "read",
    expose: ["agent", "mcp"],
    input: json(v.strictObject({ uri: Uri })),
    output: json(v.object({ project: v.optional(ProjectSchema) })),
    errors: { "bad-uri": BadUri },
  }),
);
/** "Open as project…": writes the folder's `.project/manifest.json` (its `name`, asked when
 * absent, and its `natures`, the detected ones suggested). Refused inside a project or for a
 * folder that holds one. */
export const OpenAsProject = resultOf<{ project: ProjectData } | { cancelled: true }>()(
  commandToken(`${ID}/open-as-project`, {
    title: "Open as Project…",
    expose: ["agent", "mcp"],
    input: json(
      v.strictObject({
        uri: Target("The folder; the selection's when absent"),
        name: optional(v.string(), "The project's name; asked in a dialog when absent"),
        natures: optional(
          v.array(v.string()),
          "Its natures; the detected ones suggested when absent",
        ),
      }),
    ),
    output: json(v.union([v.object({ project: ProjectSchema }), Cancelled])),
    errors: {
      ...storage,
      ...asking,
      "no-folder": error({}, "Open as project: no folder"),
      "not-a-folder": NotAFolder,
      "already-a-project": error({ uri: v.string() }, "{uri} is already a project"),
      "inside-a-project": error(
        { uri: v.string(), project: v.string() },
        "{uri} is inside the project {project}",
      ),
      "holds-a-project": error(
        { uri: v.string(), project: v.string() },
        "{uri} holds the project {project}",
      ),
      "not-here": error({ uri: v.string() }, "{uri} cannot be a project here"),
    },
  }),
);

/** A project's files as a nature's detector reads them: paths under its folder ("package.json",
 * "src/main.ts"), a few levels deep and bounded, dot folders and node_modules named but not
 * entered. */
export interface ProjectListing {
  readonly paths: readonly string[];
  has(path: string): boolean;
}

/** A nature: what a project is, so which behaviour, fragments and builders apply. Its id is its
 * fragment's id or "<fragment id>/<name>" (a project naming an unknown one has that fragment
 * proposed). `detect` is cheap and synchronous, by convention over the files; its result is kept
 * for the project's change version. */
export interface NatureSpec {
  id: string;
  title?: string;
  /** The fragments a project of this nature needs (proposed to the owner when missing). */
  fragments?: readonly string[];
  detect?: (project: ProjectListing) => boolean;
}
/** Contributed through the registry, at the workspace level:
 * `provide(Nature, { level: "workspace", create: () => ({ id, detect }) })`. */
export const Nature = adapterToken<NatureSpec>(`${ID}/nature`);

/** The natures contributed here, and (given a folder `uri`) those its files show. */
export const Natures = commandToken(`${ID}/natures`, {
  title: "Natures",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({ uri: optional(v.string(), "A folder: the natures its files show") }),
  ),
  output: json(
    v.object({
      natures: v.array(v.object({ id: v.string(), title: v.string(), source: v.string() })),
      detected: v.optional(v.array(v.string())),
    }),
  ),
  errors: storage,
});
