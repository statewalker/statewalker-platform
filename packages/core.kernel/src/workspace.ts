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
// files fragment); a project is a declaration `{ name, ...options }` whose options the workspace does
// not read (the files fragment reads `files`, its storage); one memo per (resource, key) keyed by
// version.

import { Adaptable } from "./adaptable.js";
import type { Registry } from "./registry.js";
import type { View, ViewContext, ViewToken } from "./tokens.js";

/** A project as the runtime configuration stores it. Fragments read their own options. */
export interface ProjectDeclaration {
  /** Its identity: storage tables, settings and fragment data are kept by it; never changes. */
  name: string;
  /** The name a person sees (the mount's); the `name` when absent. */
  title?: string;
  /** Where its files are: `resource://<mountPoint>/<path>`, a path prefix of one or more
   * segments ("notes", "cloud/team"); the `name` when absent. */
  mountPoint?: string;
  [option: string]: unknown;
}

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
  | { kind: "project"; project: string }
  | { kind: "resource"; project: string; path: string }
  | { kind: "view"; project: string; path: string; view: string; params: Record<string, string> };

/**
 * workspace://alice/notes · project://notes · resource://notes/docs/a.md ·
 * resource+html://notes/docs/a.md?w=320
 */
export function parseUri(uri: string): ParsedUri {
  const url = new URL(uri);
  const [scheme, view] = url.protocol.slice(0, -1).split("+");
  if (scheme === "workspace") return { kind: "workspace", id: `${url.hostname}${url.pathname}` };
  if (scheme === "project") return { kind: "project", project: url.hostname };
  if (scheme === "resource") {
    // A name may hold spaces ("a copy.md"): the URL parser escapes them, the path keeps them.
    const path = decodeURIComponent(url.pathname.slice(1));
    return view
      ? {
          kind: "view",
          project: url.hostname,
          path,
          view,
          params: Object.fromEntries(url.searchParams),
        }
      : { kind: "resource", project: url.hostname, path };
  }
  throw new Error(`Unknown URI scheme: ${uri}`);
}

export class Workspace extends Adaptable {
  readonly id: string;
  #projects = new Map<string, Project>();
  #versions = new Map<string, number>();
  #listeners = new Set<(uri: string) => void>();

  constructor(o: { id: string; registry: Registry; projects: (string | ProjectDeclaration)[] }) {
    super("workspace", `workspace://${o.id}`, undefined, o.registry);
    this.id = o.id;
    for (const p of o.projects) this.addProject(p);
  }

  projects(): Project[] {
    return [...this.#projects.values()];
  }

  project(name: string): Project {
    const p = this.#projects.get(name);
    if (!p) throw new Error(`No project "${name}" in ${this.uri}`);
    return p;
  }

  addProject(declaration: string | ProjectDeclaration): Project {
    const options = typeof declaration === "string" ? { name: declaration } : declaration;
    let project = this.#projects.get(options.name);
    if (!project) {
      project = new Project(this, options);
      this.#projects.set(options.name, project);
    }
    return project;
  }

  /** A project's title or mount point changed: a new Project object for it (its resources,
   * their URIs and adapters, are made again). Refuses a mount point another project has. */
  updateProject(name: string, patch: { title?: string; mountPoint?: string }): Project {
    const old = this.project(name);
    const options = { ...old.options, ...patch };
    const next = new Project(this, options);
    for (const p of this.#projects.values())
      if (p.name !== name && p.mountPoint === next.mountPoint)
        throw new Error(`"${next.mountPoint}" is the mount point of ${p.title}`);
    this.#projects.set(name, next);
    return next;
  }

  removeProject(name: string): void {
    this.#projects.delete(name);
  }

  /** The project mounted at the longest mount point that `host/path` starts with, as a Unix
   * mount table does ("cloud/team/a.md" is in "cloud/team" before "cloud"), and the path in it. */
  mounted(host: string, path: string): { project: Project; path: string } {
    const full = path ? `${host}/${path}` : host;
    let best: Project | undefined;
    for (const p of this.#projects.values()) {
      const at = p.mountPoint;
      if ((full === at || full.startsWith(`${at}/`)) && at.length > (best?.mountPoint.length ?? -1))
        best = p;
    }
    if (!best) throw new Error(`Nothing is mounted at "${full}" in ${this.uri}`);
    return { project: best, path: full.slice(best.mountPoint.length + 1) };
  }

  resolve(uri: string): Adaptable | ResourceView<unknown> {
    const u = parseUri(uri);
    if (u.kind === "workspace") return this;
    if (u.kind === "project") return this.project(u.project);
    const { project, path } = this.mounted(u.project, u.path);
    const resource = project.resource(path);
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
}

export class Project extends Adaptable {
  readonly workspace: Workspace;
  readonly name: string;
  readonly options: ProjectDeclaration;
  #resources = new Map<string, Resource>();

  /** Where its files are (`resource://<mountPoint>/…`). */
  readonly mountPoint: string;
  /** Its name for a person. */
  readonly title: string;

  constructor(workspace: Workspace, options: ProjectDeclaration) {
    super("project", `project://${options.name}`, workspace, workspace.registry);
    this.workspace = workspace;
    this.name = options.name;
    this.options = options;
    this.mountPoint = mountPointOf(options.mountPoint ?? options.name);
    this.title = options.title || options.name;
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

export class Resource extends Adaptable {
  readonly project: Project;
  readonly workspace: Workspace;
  readonly path: string;
  override readonly mime: string;
  #memo = new Map<string, { version: number; value: unknown }>();
  #views = new Map<string, { version: number; revision: number; value: Promise<unknown> }>();
  #waits = new Map<string, Map<string, number>>();

  constructor(project: Project, path: string) {
    super("resource", `${project.root}/${path}`, project, project.registry);
    this.project = project;
    this.workspace = project.workspace;
    this.path = path;
    this.mime = mimeOfName(path);
  }

  get version(): number {
    return this.workspace.version(this.uri);
  }

  changed(): void {
    this.workspace.changed(this.uri);
  }

  /** A value derived from this resource, recomputed when the resource changes. */
  memo<T>(key: string, compute: () => T): T {
    const hit = this.#memo.get(key);
    if (hit && hit.version === this.version) return hit.value as T;
    const value = compute();
    this.#memo.set(key, { version: this.version, value });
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
    this.uri = `resource+${name}://${resource.project.mountPoint}/${resource.path}${query ? `?${query}` : ""}`;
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
