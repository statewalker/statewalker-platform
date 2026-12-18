// The files fragment's public contract: what other fragments (and the page) may import from it.
// Types and tokens only; no implementation (test/architecture.test.ts holds every fragment to it).

import type { FilesSpec, JsonSchema } from "@statewalker/core.kernel";
import { adapterToken, commandToken, type Rendition, viewToken } from "@statewalker/core.kernel";
import type { FilesApi } from "@statewalker/webrun-files";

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

export const SaveFile = commandToken<{ uri: string; text: string }, string>(`${ID}/save`);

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

/** A resource's URI, as a tool's argument. */
const uri = { type: "string", description: "A resource URI: resource://<project>/<path>" } as const;
const object = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

export const ReadFile = commandToken<
  { uri: string; encoding?: "text" | "base64" },
  { text?: string; base64?: string; mimeType: string; size: number; mtime?: number }
>(`${ID}/read`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({ uri, encoding: { type: "string", enum: ["text", "base64"] } }, ["uri"]),
});
/** Writes a file (creating its folders): `text`, or bytes as `base64`. */
export const WriteFile = commandToken<
  { uri: string; text?: string; base64?: string },
  { uri: string; size: number }
>(`${ID}/write`, {
  expose: ["agent", "mcp"],
  input: object({ uri, text: { type: "string" }, base64: { type: "string" } }, ["uri"]),
});
export const StatFile = commandToken<
  { uri: string },
  (Entry & { exists: true }) | { uri: string; exists: false }
>(`${ID}/stat`, { access: "read", expose: ["agent", "mcp"], input: object({ uri }, ["uri"]) });
/** A folder's entries; with no `uri`, the projects (each a root folder). */
export const ListFiles = commandToken<{ uri?: string }, { entries: Entry[] }>(`${ID}/list`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({ uri }),
});
export const MimeType = commandToken<{ uri: string }, { mimeType: string }>(`${ID}/mime-type`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({ uri }, ["uri"]),
});

// ---- the operations on files (apps/files' files commands): run by the explorer's menus and keys,
// the views' buttons, the JSON API and agents alike. A command with no `uri` acts on the
// `FileSelection` (the explorer's, when it is there). One that would ask (a name, a confirmation,
// a clash) takes the answer as an argument too, so a caller with no page never answers a dialog.

type Shown = { surfaceId: string };
type At = { uri?: string };
/** What to do when the target has an entry of that name: replace it, keep both (a free name),
 * skip it. Asked in a dialog when absent. */
export type OnClash = "replace" | "keep" | "skip";
type Transfer = { from: string[]; to: string; onClash?: OnClash };
const transferInput = object(
  {
    from: { type: "array", items: { type: "string" }, description: "The entries' URIs" },
    to: { type: "string", description: "The target folder" },
    onClash: {
      type: "string",
      enum: ["replace", "keep", "skip"],
      description: "When the target has an entry of that name; asked in a dialog when absent",
    },
  },
  ["from", "to"],
);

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
/** A file in its default editor (or `editor`, a provider id), revealed in the explorer; a folder
 * is revealed and expanded; a view URI (`resource+<view>://…`) in a read-only viewer of what
 * the view gives, reloaded when its file changes. */
export const OpenResource = commandToken<At & { editor?: string; reveal?: boolean }, Shown>(
  `${ID}/open`,
);
/** Picks one of the file's editors in a dialog (or `editor`). */
export const OpenWith = commandToken<At & { editor?: string }, Shown | { cancelled: true }>(
  `${ID}/open-with`,
);
/** Asks for a URI (or takes `path`) and opens it. */
export const OpenFile = commandToken<{ path?: string }, Shown | { cancelled: true }>(
  `${ID}/open-file`,
);
/** The editors that take a file, best first: each fragment declares its own (`provide(…, {
 * view: Editor, mime, extensions, title })`); `name` is its title in the interface language. */
export const EditorsFor = commandToken<
  { uri: string },
  { editors: { id: string; name: string; source: string; default: boolean }[] }
>(`${ID}/editors-for`, { access: "read" });
/** The views a file offers (`resource+<view>://…`), for "Open as…": each opens by its URI. */
export const ViewsOf = commandToken<{ uri: string }, { views: string[] }>(`${ID}/views-of`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({ uri }, ["uri"]),
});
/** Makes `editor` (asked when absent) the default of the file's extension. */
export const ConfigureDefaultEditor = commandToken<
  At & { editor?: string },
  { pattern: string; editor: string } | { cancelled: true }
>(`${ID}/configure-default-editor`);

// ---- creating, renaming, deleting -----------------------------------------------------------
/** Writes files into the folder at `uri` (a file's: its folder; none: the selection's). The page's
 * Upload item picks them and sends each as base64. */
export const Upload = commandToken<
  At & { files: { name: string; base64: string }[] },
  { uris: string[] }
>(`${ID}/upload`);
/** A file's name and bytes (base64), which the page's Download item saves. */
export const Download = commandToken<At, { name: string; base64: string }>(`${ID}/download`, {
  access: "read",
});
/** In the folder `uri` (or the selection's), named `name` (asked when absent); a file opens. */
export const NewFile = commandToken<At & { name?: string }, { uri: string } | { cancelled: true }>(
  `${ID}/new-file`,
  {
    expose: ["agent", "mcp"],
    input: {
      type: "object",
      properties: {
        uri: { type: "string", description: "The folder (resource://<project>/<path>)" },
        name: { type: "string", description: "The file's name; asked in a dialog when absent" },
      },
      additionalProperties: false,
    },
  },
);
export const NewFolder = commandToken<
  At & { name?: string },
  { uri: string } | { cancelled: true }
>(`${ID}/new-folder`, {
  expose: ["agent", "mcp"],
  input: object(
    {
      uri: { type: "string", description: "The parent folder (resource://<project>/<path>)" },
      name: { type: "string", description: "The folder's name; asked in a dialog when absent" },
    },
    [],
  ),
});
export const Rename = commandToken<At & { name?: string }, { uri: string } | { cancelled: true }>(
  `${ID}/rename`,
  {
    expose: ["agent", "mcp"],
    input: object(
      {
        uri,
        name: { type: "string", description: "The new name; asked in a dialog when absent" },
      },
      [],
    ),
  },
);
/** Moves `from` to `to` (into it when `to` is a folder); open editors follow. */
export const Move = commandToken<{ from: string; to: string }, { uri: string }>(`${ID}/move`, {
  expose: ["agent", "mcp"],
  input: object(
    { from: uri, to: { type: "string", description: "The target folder, or the new URI" } },
    ["from", "to"],
  ),
});
/** Deletes `uri` (or `uris`, or the selection) after a dialog, unless `confirm` is false or the
 * setting "Confirm delete" is off; its open editors close. */
export const Delete = commandToken<
  At & { uris?: string[]; confirm?: boolean },
  { deleted: string[] } | { cancelled: true }
>(`${ID}/delete`, {
  expose: ["agent", "mcp"],
  input: {
    type: "object",
    properties: {
      uri: { type: "string" },
      uris: { type: "array", items: { type: "string" } },
      confirm: { type: "boolean", description: "false: no dialog (an agent with no page)" },
    },
    additionalProperties: false,
  },
});
/** A copy beside it, under a free name ("a copy.md"). */
export const Duplicate = commandToken<At, { uri: string }>(`${ID}/duplicate`, {
  expose: ["agent", "mcp"],
  input: object({ uri }, []),
});

// ---- the clipboard, copy-to and move-to ---------------------------------------------------
export const Copy = commandToken<At & { uris?: string[] }, { clipboard: string[] }>(`${ID}/copy`);
export const Cut = commandToken<At & { uris?: string[] }, { clipboard: string[] }>(`${ID}/cut`);
/** The clipboard into the folder `uri` (or the selection's); a copy into its own folder takes a
 * free name. */
export const Paste = commandToken<At & { onClash?: OnClash }, { done: string[] }>(`${ID}/paste`);
/** Entries into the folder `to`, across projects too; a folder never goes inside itself. */
export const CopyTo = commandToken<Transfer, { done: string[] }>(`${ID}/copy-to`, {
  expose: ["agent", "mcp"],
  input: transferInput,
});
export const MoveTo = commandToken<Transfer, { done: string[] }>(`${ID}/move-to`, {
  expose: ["agent", "mcp"],
  input: transferInput,
});

/** The URI, as a notification (the page copies it). */
export const CopyPath = commandToken<At, { uri: string }>(`${ID}/copy-path`);

// ---- storages -------------------------------------------------------------------------------
/** Mounts a storage as the project `name` (its id), shown as `title`, its files at
 * `resource://<mountPoint>/…` (both `name` when absent). */
export const Mount = commandToken<
  {
    name: string;
    backend: string;
    root?: string;
    handle?: string;
    title?: string;
    mountPoint?: string;
  },
  { projects: string[] }
>(`${ID}/mount`);
/** Renames a mount for people (`title`), or moves it to another mount point: its open editors
 * close, as for a move. */
export const EditMount = commandToken<
  { name: string; title?: string; mountPoint?: string },
  { name: string; title: string; mountPoint: string }
>(`${ID}/edit-mount`);
/** Takes a project out of the workspace (its files stay in their storage). */
export const Unmount = commandToken<
  { name?: string; uri?: string; confirm?: boolean },
  { projects: string[] }
>(`${ID}/unmount`);

// ---- the project change stream (statewalker-root#857, ADR projects-natures-builders-and-history 8)

/** One batch of changes: the resources it touched, in order of arrival. `runtime`: written inside
 * the runtime (reported at once); `outside`: seen by the host's watcher or a scan. */
export interface ChangeBatch {
  seq: number;
  origin: "runtime" | "outside";
  uris: string[];
}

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
export const Changes = commandToken<{ since?: number }, { seq: number; batches: ChangeBatch[] }>(
  `${ID}/changes`,
  {
    access: "read",
    expose: ["agent", "mcp"],
    input: object({ since: { type: "number" } }),
  },
);
/** Watches the storage of `uri` for outside changes (`open: false`: stops this runtime's watch);
 * answers how. */
export const WatchFiles = commandToken<
  { uri: string; open?: boolean },
  { watching: "watcher" | "scan" | "none" }
>(`${ID}/watch`, {
  access: "read",
  input: object({ uri, open: { type: "boolean" } }, ["uri"]),
});

// ---- projects (statewalker-root#857, ADR projects-natures-builders-and-history 2-7, 9-10) -----

/** Where a folder's project configuration is, under the folder. */
export const MANIFEST = ".project/manifest.json";

/** What `.project/manifest.json` holds: configuration a person writes, never access (path rules
 * and roles stay in the runtime configuration). Unknown fields are kept and ignored. */
export interface ProjectManifest {
  name?: string;
  /** Natures turned on (a list), or on and off (`{ "<nature>": true | false }`) over the
   * detectors. */
  natures?: string[] | Record<string, boolean>;
  /** Fragments the project asks for: proposed to the owner when the application lacks them. */
  fragments?: string[];
  /** Its builders and their output folder (read by the builder fragments). */
  builders?: unknown[];
  output?: string;
  /** Project-scope settings, "<fragment-id>/<key>" -> value: the narrowest scope. */
  settings?: Record<string, unknown>;
  [field: string]: unknown;
}

/** A project the runtime configuration declares on a mount (its declaration's `projects`), for
 * a storage that cannot hold `.project/`: `path` under the mount's root ("" for the root). Its
 * fields win over the folder's manifest. */
export interface DeclaredProject extends ProjectManifest {
  path: string;
}

/** A project as one caller sees it. */
export interface ProjectInfo {
  /** Its folder's resource URI. */
  uri: string;
  /** The declaration's or the manifest's name, else the folder's. */
  name: string;
  /** The runtime configuration declares it. */
  declared: boolean;
  /** The manifest as read; absent when there is none or the caller may not read it. */
  manifest?: ProjectManifest;
  /** Its natures: those detected, turned on or off by the declaration and the manifest. */
  natures: string[];
  /** Fragments its natures or manifest ask for that this runtime does not have. */
  missing: string[];
  /** Its project-scope settings (the declaration's over the manifest's). */
  settings: Record<string, unknown>;
}

/** The projects of the workspace, found lazily per mount and cached (the change stream keeps the
 * cache current). With a `caller`, only what they see. */
export interface ProjectsApi {
  list(options?: { caller?: string; under?: string }): Promise<ProjectInfo[]>;
  /** The project holding `uri` (the folder itself, or one above it). */
  of(uri: string, options?: { caller?: string }): Promise<ProjectInfo | undefined>;
}
export const ProjectsOf = adapterToken<ProjectsApi>(`${ID}/projects`);

/** Every project the caller sees (under `under`, a folder, when given). */
export const Projects = commandToken<{ under?: string }, { projects: ProjectInfo[] }>(
  `${ID}/projects`,
  {
    access: "read",
    expose: ["agent", "mcp"],
    input: object({ under: { type: "string", description: "Only projects under this folder" } }),
  },
);
/** The project holding a resource, if any. */
export const ProjectOf = commandToken<{ uri: string }, { project?: ProjectInfo }>(
  `${ID}/project-of`,
  { access: "read", expose: ["agent", "mcp"], input: object({ uri }, ["uri"]) },
);
/** "Open as project…": writes the folder's `.project/manifest.json` (its `name`, asked when
 * absent, and its `natures`, the detected ones suggested). Refused inside a project or for a
 * folder that holds one. */
export const OpenAsProject = commandToken<
  { uri?: string; name?: string; natures?: string[] },
  { project: ProjectInfo } | { cancelled: true }
>(`${ID}/open-as-project`, {
  expose: ["agent", "mcp"],
  input: object({
    uri: { type: "string", description: "The folder (resource://<project>/<path>)" },
    name: { type: "string", description: "The project's name; asked in a dialog when absent" },
    natures: { type: "array", items: { type: "string" } },
  }),
});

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
export const Natures = commandToken<
  { uri?: string },
  { natures: { id: string; title: string; source: string }[]; detected?: string[] }
>(`${ID}/natures`, { access: "read", expose: ["agent", "mcp"], input: object({ uri }) });
