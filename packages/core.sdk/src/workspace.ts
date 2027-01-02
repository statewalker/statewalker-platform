// PROTOTYPE: Workspace / Project / Resource / view, addressed by URI. Knows nothing about Durable
// Objects, Workers or storage: everything a handle can do comes from adapters.
//
// Sources:
//   - workspace.core Workspace/Project/Resource (path-keyed, FilesApi inside, top-level folder =
//     project): statewalker-platform packages/workspace.core/src/public/types/{workspace,project,resource}.ts
//   - URI forms and views: statewalker-root#703 Q8/Q12, porcelain-walkthrough.md
//     ("resource+<view>://", short form resolved in the current workspace)
//   - version-keyed caches: statewalker-root#702 (prior art)
//
// Simplified: no FilesApi in the workspace (files are an adapter like any other, contributed by the
// files fragment); a mount is a declaration `{ name, ...options }` whose options the workspace does
// not read (the files fragment reads `files`, its storage); one memo per (resource, key) keyed by
// version.

import { Adaptable } from "./adaptable.js";
import type { Registry } from "./registry.js";
import type { DeclaredProject, FilesSpec, ProjectData, ProjectManifest } from "./storage.js";
import type { ChangeToken, View, ViewContext, ViewToken } from "./tokens.js";
import { childUri, uriPath } from "./uris.js";

/** A mount as the runtime configuration stores it: where a storage attaches to the one composite
 * file system (ADR projects-natures-builders-and-history 2). Fragments read their own options
 * (the files fragment reads `files`, its storage). */
export interface MountDeclaration {
  /** Its identity: storage tables, settings and fragment data are kept by it; never changes. */
  name: string;
  /** The name a person sees (the mount's); the `name` when absent. */
  title?: string;
  /** Where its files are: `resource://<mountPoint>/<path>`, a path prefix of one or more
   * segments ("notes", "cloud/team"); the `name` when absent. */
  mountPoint?: string;
  /** It shows other folders' files, and keeps none of its own (a git version of a folder, a
   * comparison of folders): see `ShownFolders`. */
  shows?: ShownFolders;
  /** A fragment of this runtime keeps its files (a deployment), so it is the runtime's own, in its
   * export and not in the owner's profile, whatever its backend. Only a runtime's own work mounts
   * one, never a caller. */
  ofRuntime?: true;
  [option: string]: unknown;
}

/** What a mount without files of its own shows (statewalker-platform#831). It is the runtime's,
 * never in the owner's profile nor in an export, and goes once a folder it shows is unmounted or
 * moved. Nobody may write in it, and a caller's access follows the folders: at a path, at most
 * what they may do at that path in each of `folders`, and nothing at all while a URI of `reads`
 * is hidden from them. */
export interface ShownFolders {
  /** The folders' URIs, at least one. */
  folders: string[];
  /** What its files are read from besides: a repository's `.git`. */
  reads?: string[];
}

/** What `RuntimeApi.updateMount` changes of a mount: what is absent stays. */
export interface MountPatch {
  title?: string;
  mountPoint?: string;
  /** Its storage's spec, as `MountDeclaration` holds it for the files fragment. */
  files?: FilesSpec;
}

/** @deprecated The mount's declaration: `MountDeclaration`. Removed after the next release
 * (statewalker-root#857). */
export type ProjectDeclaration = MountDeclaration;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A mount point as stored ("cloud/team"): no slashes around; the first segment is a URI host
 * (lower case, digits, "-"), the others any names. Throws on anything else. */
export function mountPointOf(value: string): string {
  const segments = value
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .split("/");
  const [host, ...rest] = segments;
  if (!host || !/^[a-z0-9][a-z0-9-]*$/.test(host) || rest.some((s) => !/^[^/\\]+$/.test(s.trim())))
    throw new Error(
      `Not a mount point: "${value}" (segments like "notes" or "cloud/team"; the first in lower case, digits and "-")`,
    );
  return segments.map((s) => s.trim()).join("/");
}

// apps/files' built-in file types (files.core BUILTIN_FILE_TYPES), by lower-case extension.
const MIME: Record<string, string> = {
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  text: "text/plain",
  log: "text/plain",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  ts: "text/typescript",
  tsx: "text/typescript",
  mts: "text/typescript",
  cts: "text/typescript",
  js: "text/javascript",
  jsx: "text/javascript",
  mjs: "text/javascript",
  cjs: "text/javascript",
  json: "application/json",
  jsonc: "application/json",
  css: "text/css",
  html: "text/html",
  htm: "text/html",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
};

/** A name's MIME type, from its extension in any case; `application/octet-stream` if unknown. */
export function mimeOfName(name: string): string {
  const dot = name.lastIndexOf(".");
  const ext = dot > name.lastIndexOf("/") && dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  return (Object.hasOwn(MIME, ext) && MIME[ext]) || "application/octet-stream";
}

export type ParsedUri =
  | { kind: "workspace"; id: string }
  | { kind: "mount"; mount: string }
  | { kind: "project"; project: string }
  | { kind: "resource"; host: string; path: string }
  | { kind: "view"; host: string; path: string; view: string; params: Record<string, string> };

/** A decoded path without empty or `.` segments and with `..` resolved; throws for a climb above
 * the root, which opens nothing. */
function normalisePath(decoded: string, uri: string): string {
  const segments: string[] = [];
  for (const segment of decoded.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (!segments.length) throw new Error(`Not a resource URI: ${uri}`);
      segments.pop();
    } else segments.push(segment);
  }
  return segments.join("/");
}

/**
 * workspace://alice/notes · mount://notes · project://site · resource://notes/docs/a.md ·
 * resource+html://notes/docs/a.md?w=320
 */
export function parseUri(uri: string): ParsedUri {
  // As the path rules read it (access/paths.ts `urlOf`; neither folder imports the other): a name
  // keeps what the URL parser drops, control characters anywhere and spaces at the ends.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is escaped
  const url = new URL(uri.replace(/[\u0000-\u001f]|^ | (?=$|[#?])/g, encodeURIComponent));
  const [scheme, view, more] = url.protocol.slice(0, -1).split("+");
  // `resource+://` and `resource+html+x://` are no other names of what `resource://` opens
  if (view === "" || more !== undefined) throw new Error(`Unknown URI scheme: ${uri}`);
  if (scheme === "workspace") return { kind: "workspace", id: `${url.hostname}${url.pathname}` };
  if (scheme === "mount") return { kind: "mount", mount: url.hostname };
  if (scheme === "project") return { kind: "project", project: decodeURIComponent(url.hostname) };
  if (scheme === "resource") {
    // A name may hold spaces ("a copy.md"): the URL parser escapes them, the path keeps them.
    // The decoded path is normalised before it is routed to a mount, as core.sdk/access' `resourceOf`
    // and the files layer name it (#241): empty and `.` segments dropped, `..` resolved.
    const path = normalisePath(decodeURIComponent(url.pathname), uri);
    return view
      ? {
          kind: "view",
          host: url.hostname,
          path,
          view,
          params: Object.fromEntries(url.searchParams),
        }
      : { kind: "resource", host: url.hostname, path };
  }
  throw new Error(`Unknown URI scheme: ${uri}`);
}

export class Workspace extends Adaptable {
  readonly id: string;
  #mounts = new Map<string, Mount>();
  #versions = new Map<string, number>();
  #listeners = new Set<(uri: string) => void>();
  #published = new Set<(change: string, payload: unknown) => void>();

  constructor(o: {
    id: string;
    registry: Registry;
    mounts?: (string | MountDeclaration)[];
    /** @deprecated `mounts`. Removed after the next release (statewalker-root#857). */
    projects?: (string | MountDeclaration)[];
    /** The projects the runtime configuration declares (ADR 6). */
    declared?: DeclaredProject[];
  }) {
    super("workspace", `workspace://${o.id}`, undefined, o.registry);
    this.id = o.id;
    this.#declared = o.declared ?? [];
    for (const p of o.mounts ?? o.projects ?? []) this.addMount(p);
  }

  #declared: DeclaredProject[];

  /** The projects the runtime configuration declares, by their folders' URIs. */
  declaredProjects(): readonly DeclaredProject[] {
    return this.#declared;
  }

  /** The configuration's declarations changed (a mount moved, the user's mounts read again). */
  setDeclaredProjects(declared: DeclaredProject[]): void {
    this.#declared = declared;
  }

  mounts(): Mount[] {
    return [...this.#mounts.values()];
  }

  /** The mounts that keep files of their own: without those that show other folders' (`shows`),
   * whose files are searched, built and listed where they are. */
  storages(): Mount[] {
    return this.mounts().filter((m) => !m.shows);
  }

  mount(name: string): Mount {
    const p = this.#mounts.get(name);
    if (!p) throw new Error(`No mount "${name}" in ${this.uri}`);
    return p;
  }

  addMount(declaration: string | MountDeclaration): Mount {
    const options = typeof declaration === "string" ? { name: declaration } : declaration;
    let mount = this.#mounts.get(options.name);
    if (!mount) {
      mount = new Mount(this, options);
      this.#mounts.set(options.name, mount);
    }
    return mount;
  }

  /** A mount's title, mount point or storage changed: a new Mount object for it (its resources,
   * their URIs and adapters, are made again). Refuses a mount point another mount has. */
  updateMount(name: string, patch: MountPatch): Mount {
    const old = this.mount(name);
    const options = { ...old.options, ...patch };
    const next = new Mount(this, options);
    for (const p of this.#mounts.values())
      if (p.name !== name && p.mountPoint === next.mountPoint)
        throw new Error(`"${next.mountPoint}" is the mount point of ${p.title}`);
    this.#mounts.set(name, next);
    return next;
  }

  removeMount(name: string): void {
    this.#mounts.delete(name);
  }

  /** The mount at the longest mount point that `host/path` starts with, as a Unix
   * mount table does ("cloud/team/a.md" is in "cloud/team" before "cloud"), and the path in it. */
  mounted(host: string, path: string): { mount: Mount; path: string } {
    const full = path ? `${host}/${path}` : host;
    let best: Mount | undefined;
    for (const p of this.#mounts.values()) {
      const at = p.mountPoint;
      if ((full === at || full.startsWith(`${at}/`)) && at.length > (best?.mountPoint.length ?? -1))
        best = p;
    }
    if (!best) throw new Error(`Nothing is mounted at "${full}" in ${this.uri}`);
    return { mount: best, path: full.slice(best.mountPoint.length + 1) };
  }

  // ---- projects: folders with a manifest, or declared (ADR projects-natures-builders-and-history
  // 3, 6). The files fragment finds them and keeps this list current (`setProjects`); this is the
  // runtime's own view, unfiltered: what a caller sees comes from the `Projects` adapter.

  #projects = new Map<string, Project>();

  /** The projects found so far (each mount is scanned when first asked). */
  projects(): Project[] {
    return [...this.#projects.values()];
  }

  project(name: string): Project {
    const p = this.#projects.get(name);
    if (!p) throw new Error(`No project "${name}" in ${this.uri}`);
    return p;
  }

  /** The project holding `uri` (its folder or anything under it), among those found. */
  projectOf(uri: string): Project | undefined {
    const at = uri.replace(/\/+$/, "");
    for (const p of this.#projects.values())
      if (at === p.root || at.startsWith(`${p.root}/`)) return p;
    return undefined;
  }

  /** Replaces the projects found on mounts `of` (all when omitted) by `found`. A folder that
   * stays keeps its Project, and its name, whatever order the projects come in (its adapters'
   * caches with it); a new one gets its name, or the first "<name>-<n>" free. */
  setProjects(found: ProjectData[], of?: string[]): void {
    const roots = (of ?? []).map((m) => this.mount(m).root);
    const replaced = (p: Project) =>
      !of || roots.some((root) => p.root === root || p.root.startsWith(`${root}/`));
    const all = [...this.#projects.values()];
    const byRoot = new Map(all.map((p) => [p.root, p]));
    const next = new Map(all.filter((p) => !replaced(p)).map((p) => [p.name, p]));
    const fresh: ProjectData[] = [];
    for (const data of found) {
      const old = byRoot.get(data.uri);
      const base = data.name || "project";
      const same =
        old && (old.name === base || new RegExp(`^${escapeRegExp(base)}-\\d+$`).test(old.name));
      if (old && same && !next.has(old.name)) next.set(old.name, old.update(data));
      else fresh.push(data);
    }
    // removed after the next release: a project never takes a mount's name, so that
    // `project://<mount>` keeps reading the mount (statewalker-root#857)
    const taken = (name: string) => next.has(name) || this.#mounts.has(name);
    for (const data of fresh) {
      const base = data.name || "project";
      let name = base;
      for (let i = 2; taken(name); i++) name = `${base}-${i}`;
      next.set(name, new Project(this, { ...data, name }));
    }
    this.#projects = next;
  }

  resolve(uri: string): Adaptable | ResourceView<unknown> {
    const u = parseUri(uri);
    if (u.kind === "workspace") return this;
    if (u.kind === "mount") return this.mount(u.mount);
    if (u.kind === "project") {
      const project = this.#projects.get(u.project);
      if (project) return project;
      // removed after the next release: project://<name> named a mount (statewalker-root#857)
      if (this.#mounts.has(u.project)) return this.mount(u.project);
      throw new Error(`No project "${u.project}" in ${this.uri}`);
    }
    const { mount, path } = this.mounted(u.host, u.path);
    const resource = mount.resource(path);
    return u.kind === "view" ? resource.view(u.view, u.params) : resource;
  }

  /** A resource by URI; throws for any other kind of URI. */
  resource(uri: string): Resource {
    const handle = this.resolve(uri);
    if (!(handle instanceof Resource)) throw new Error(`Not a resource URI: ${uri}`);
    return handle;
  }

  /** A resource changed: its memoized views recompute, listeners hear it. */
  changed(uri: string): void {
    this.#versions.set(uri, this.version(uri) + 1);
    for (const l of this.#listeners) l(uri);
  }

  version(uri: string): number {
    return this.#versions.get(uri) ?? 0;
  }

  onChange(listener: (uri: string) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Announces a typed change (`changeToken`, ADR fragment-declaration-api, point 12): the
   * runtime's hub hears it and reloads the open objects whose view type declares it
   * (`ViewType.on`). Each listener gets its own copy of the payload, which must be cloneable. */
  publish<T>(change: ChangeToken<T>, payload: T): void {
    for (const l of [...this.#published]) l(change.id, structuredClone(payload));
  }

  /** Hears every typed change announced here; returns what stops it. */
  onPublish(listener: (change: string, payload: unknown) => void): () => void {
    this.#published.add(listener);
    return () => this.#published.delete(listener);
  }
}

export class Mount extends Adaptable {
  readonly workspace: Workspace;
  readonly name: string;
  readonly options: MountDeclaration;
  #resources = new Map<string, Resource>();

  /** Where its files are (`resource://<mountPoint>/…`). */
  readonly mountPoint: string;
  /** Its name for a person. */
  readonly title: string;

  constructor(workspace: Workspace, options: MountDeclaration) {
    super("mount", `mount://${options.name}`, workspace, workspace.registry);
    this.workspace = workspace;
    this.name = options.name;
    this.options = options;
    this.mountPoint = mountPointOf(options.mountPoint ?? options.name);
    this.title = options.title || options.name;
  }

  /** The folders it shows, when it keeps no files of its own. */
  get shows(): ShownFolders | undefined {
    return this.options.shows;
  }

  /** Its root's URI: `resource://<mountPoint>`. */
  get root(): string {
    return `resource://${this.mountPoint}`;
  }

  /** The resources made so far (each `resource(path)` call keeps its handle). */
  resources(): Resource[] {
    return [...this.#resources.values()];
  }

  resource(path: string): Resource {
    let resource = this.#resources.get(path);
    if (!resource) {
      resource = new Resource(this, path);
      this.#resources.set(path, resource);
    }
    return resource;
  }
}

/** A project (ADR projects-natures-builders-and-history 3): a folder holding
 * `.project/manifest.json`, or one the runtime configuration declares, wherever its mount
 * attached the storage. Its adapters are at the level "project"; its files are resources under
 * `root`. */
export class Project extends Adaptable {
  readonly workspace: Workspace;
  readonly name: string;
  #data: ProjectData;

  constructor(workspace: Workspace, data: ProjectData) {
    super("project", `project://${encodeURIComponent(data.name)}`, workspace, workspace.registry);
    this.workspace = workspace;
    this.name = data.name;
    this.#data = data;
  }

  /** Its folder's resource URI. */
  get root(): string {
    return this.#data.uri;
  }
  get declared(): boolean {
    return this.#data.declared;
  }
  get manifest(): ProjectManifest | undefined {
    return this.#data.manifest;
  }
  get natures(): readonly string[] {
    return this.#data.natures;
  }
  get missing(): readonly string[] {
    return this.#data.missing;
  }
  get settings(): Readonly<Record<string, unknown>> {
    return this.#data.settings;
  }
  /** Its folder. */
  get folder(): Resource {
    return this.workspace.resource(this.root);
  }
  data(): ProjectData {
    return { ...this.#data, name: this.name };
  }

  /** New data for the same folder (a manifest changed). */
  update(data: ProjectData): this {
    this.#data = { ...data, name: this.name };
    return this;
  }
}

export class Resource extends Adaptable {
  /** The mount its storage attaches at. */
  readonly mount: Mount;
  readonly workspace: Workspace;
  readonly path: string;
  override readonly mime: string;
  #memo = new Map<string, { version: number; value: unknown }>();
  #views = new Map<string, { version: number; revision: number; value: Promise<unknown> }>();
  #waits = new Map<string, Map<string, number>>();

  constructor(mount: Mount, path: string) {
    super("resource", childUri(mount.root, path), mount, mount.registry);
    this.mount = mount;
    this.workspace = mount.workspace;
    this.path = path;
    this.mime = mimeOfName(path);
  }

  get version(): number {
    return this.workspace.version(this.uri);
  }

  /** The project holding it, among those found (`Workspace.projectOf`). */
  get project(): Project | undefined {
    return this.workspace.projectOf(this.uri);
  }

  changed(): void {
    this.workspace.changed(this.uri);
  }

  /** A value derived from this resource, recomputed when the resource changes. A promise that
   * fails is not kept. */
  memo<T>(key: string, compute: () => T): T {
    const hit = this.#memo.get(key);
    if (hit && hit.version === this.version) return hit.value as T;
    const value = compute();
    const kept = { version: this.version, value };
    this.#memo.set(key, kept);
    if (value instanceof Promise)
      value.catch(() => this.#memo.get(key) === kept && this.#memo.delete(key));
    return value;
  }

  view<R>(name: ViewToken<R> | string, params: Record<string, string> = {}): ResourceView<R> {
    return new ResourceView<R>(this, typeof name === "string" ? name : name.id, params);
  }

  /** The views it offers now (names, once each, best provider's order): "Open as…", the edge. */
  views(): string[] {
    return [...new Set(this.list().flatMap((p) => (p.view ? [p.view] : [])))];
  }

  /** Which views (keys) wait on which, while they are in flight: `waitFor` adds one wait and
   * returns its removal; `waitPath` is a path of waits from `from` to `to`, if there is one. */
  waitFor(from: string, to: string): () => void {
    const waits = this.#waits.get(from) ?? new Map<string, number>();
    this.#waits.set(from, waits);
    waits.set(to, (waits.get(to) ?? 0) + 1);
    return () => {
      const n = (waits.get(to) ?? 1) - 1;
      if (n > 0) waits.set(to, n);
      else waits.delete(to);
    };
  }

  waitPath(from: string, to: string, seen = new Set<string>()): string[] | undefined {
    if (from === to) return [to];
    if (seen.has(from)) return undefined;
    seen.add(from);
    for (const next of this.#waits.get(from)?.keys() ?? []) {
      const rest = this.waitPath(next, to, seen);
      if (rest) return [from, ...rest];
    }
    return undefined;
  }

  /** A view's result kept for this resource's version and the registry's revision; the promise
   * is shared while it runs, dropped if it fails. */
  cached<T>(key: string, compute: () => Promise<T>): Promise<T> {
    const version = this.version;
    const revision = this.registry.revision;
    const hit = this.#views.get(key);
    if (hit && hit.version === version && hit.revision === revision) return hit.value as Promise<T>;
    const value = compute();
    const entry = { version, revision, value };
    this.#views.set(key, entry);
    value.catch(() => {
      if (this.#views.get(key) === entry) this.#views.delete(key);
    });
    return value;
  }
}

/** An address for one adapter of a resource, with parameters. Not a fourth adapter level.
 *
 * `open()` asks the view's providers, best first, the first that does not decline answering. A
 * provider marked `cache` answers once per (params, resource version, registry revision): the
 * promise is shared while in flight, a failure is not kept, and a result computed while the
 * resource changed is kept for the version it started from only. A view opens the views it is
 * made from through its `ViewContext`, which carries the chain: a view met twice is a cycle. */
export class ResourceView<R> {
  readonly resource: Resource;
  readonly name: string;
  readonly params: Record<string, string>;
  readonly uri: string;

  constructor(resource: Resource, name: string, params: Record<string, string>) {
    this.resource = resource;
    this.name = name;
    this.params = params;
    const query = new URLSearchParams(params).toString();
    this.uri = `resource+${name}://${resource.mount.mountPoint}/${uriPath(resource.path)}${query ? `?${query}` : ""}`;
  }

  open(): Promise<R> {
    return this.#open([], undefined);
  }

  /** Opens it with one provider (by id), not the best: "Open With". */
  openWith(provider: string): Promise<R> {
    return this.#open([], provider);
  }

  /** `chain`: the views (with their params) being opened above this one. */
  /** Its name and sorted params: what the cache and the cycle checks know it by. */
  get key(): string {
    return `${this.name}?${new URLSearchParams(Object.entries(this.params).sort()).toString()}`;
  }

  #open(chain: readonly string[], only: string | undefined): Promise<R> {
    const { resource } = this;
    const key = this.key;
    if (chain.includes(key)) {
      const names = [...chain.slice(chain.indexOf(key)), key].map((k) => k.replace(/\?$/, ""));
      return Promise.reject(new Error(`View cycle on ${resource.uri}: ${names.join(" -> ")}`));
    }
    for (const provider of resource.registry.views(resource, this.name)) {
      if (only && provider.id !== only) continue;
      const adapter = provider.create(resource) as View<R> | undefined;
      if (adapter === undefined) continue;
      const context: ViewContext = {
        open: <T>(view: ViewToken<T> | string, params: Record<string, string> = {}) => {
          const child = resource.view<T>(view, params);
          // two opens entering a cycle from both ends meet through the cache's shared promises,
          // where neither chain sees the other: the waits in flight do
          // (a cycle within this chain is named by the chain, below)
          const own = child.key === key || chain.includes(child.key);
          const loop = own ? undefined : resource.waitPath(child.key, key);
          if (loop)
            return Promise.reject(
              new Error(
                `View cycle on ${resource.uri}: ${[key, ...loop].map((k) => k.replace(/\?$/, "")).join(" -> ")}`,
              ),
            );
          const done = resource.waitFor(key, child.key);
          return child.#open([...chain, key], undefined).finally(done);
        },
      };
      const run = () => adapter.open(this.params, context);
      return provider.cache ? resource.cached(`${provider.id}|${key}`, run) : run();
    }
    return Promise.reject(
      new Error(
        `No view "${this.name}"${only ? ` by ${only}` : ""} for ${resource.uri} (${resource.mime})`,
      ),
    );
  }
}
