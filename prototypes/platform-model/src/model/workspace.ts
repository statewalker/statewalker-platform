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

import { Adaptable } from "./adaptable.ts";
import type { Registry } from "./registry.ts";
import type { View, ViewToken } from "./tokens.ts";

/** A project as the runtime configuration stores it. Fragments read their own options. */
export interface ProjectDeclaration {
  name: string;
  [option: string]: unknown;
}

const MIME: Record<string, string> = {
  md: "text/markdown",
  txt: "text/plain",
  json: "application/json",
  js: "text/javascript",
  ts: "text/typescript",
  png: "image/png",
  pdf: "application/pdf",
  jpg: "image/jpeg",
  html: "text/html",
};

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

  removeProject(name: string): void {
    this.#projects.delete(name);
  }

  resolve(uri: string): Adaptable | ResourceView<unknown> {
    const u = parseUri(uri);
    if (u.kind === "workspace") return this;
    if (u.kind === "project") return this.project(u.project);
    const resource = this.project(u.project).resource(u.path);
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

  constructor(workspace: Workspace, options: ProjectDeclaration) {
    super("project", `project://${options.name}`, workspace, workspace.registry);
    this.workspace = workspace;
    this.name = options.name;
    this.options = options;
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

  constructor(project: Project, path: string) {
    super("resource", `resource://${project.name}/${path}`, project, project.registry);
    this.project = project;
    this.workspace = project.workspace;
    this.path = path;
    this.mime = MIME[path.split(".").pop() ?? ""] ?? "application/octet-stream";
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
}

/** An address for one adapter of a resource, with parameters. Not a fourth adapter level. */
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
    this.uri = `resource+${name}://${resource.project.name}/${resource.path}${query ? `?${query}` : ""}`;
  }

  async open(): Promise<R> {
    const provider = this.resource.registry.view(this.resource, this.name);
    if (!provider)
      throw new Error(`No view "${this.name}" for ${this.resource.uri} (${this.resource.mime})`);
    return (this.resource.getById(provider.id) as View<R>).open(this.params);
  }
}
