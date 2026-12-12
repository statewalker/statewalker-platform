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
// not read (the files fragment reads `files`, its storage); no LRU; one memo per (resource, key)
// keyed by version.

import { Adaptable } from "./adapters.js";

const MIME = {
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

/**
 * workspace://alice/notes · project://notes · resource://notes/docs/a.md ·
 * resource+html://notes/docs/a.md?w=320
 */
export function parseUri(uri) {
  const url = new URL(uri);
  const [scheme, view] = url.protocol.slice(0, -1).split("+");
  const params = Object.fromEntries(url.searchParams);
  if (scheme === "workspace") return { kind: "workspace", id: `${url.hostname}${url.pathname}` };
  if (scheme === "project") return { kind: "project", project: url.hostname };
  if (scheme === "resource")
    return {
      kind: view ? "view" : "resource",
      project: url.hostname,
      path: url.pathname.slice(1),
      view,
      params,
    };
  throw new Error(`Unknown URI scheme: ${uri}`);
}

export class Workspace extends Adaptable {
  #projects = new Map();
  #versions = new Map();
  #listeners = new Set();

  /** @param {{ id: string, registry: import("./adapters.js").Registry, projects: (string | { name: string })[] }} o */
  constructor({ id, registry, projects }) {
    super("workspace", `workspace://${id}`, undefined, registry);
    this.id = id;
    for (const p of projects) this.addProject(p);
  }

  projects() {
    return [...this.#projects.values()];
  }

  project(name) {
    const p = this.#projects.get(name);
    if (!p) throw new Error(`No project "${name}" in ${this.uri}`);
    return p;
  }

  addProject(declaration) {
    const options = typeof declaration === "string" ? { name: declaration } : declaration;
    if (!this.#projects.has(options.name))
      this.#projects.set(options.name, new Project(this, options));
    return this.#projects.get(options.name);
  }

  resolve(uri) {
    const u = parseUri(uri);
    if (u.kind === "workspace") return this;
    if (u.kind === "project") return this.project(u.project);
    const resource = this.project(u.project).resource(u.path);
    return u.kind === "view" ? resource.view(u.view, u.params) : resource;
  }

  /** A resource changed: its memoized views recompute, listeners hear it. */
  changed(uri) {
    this.#versions.set(uri, this.version(uri) + 1);
    for (const l of this.#listeners) l(uri);
  }

  version(uri) {
    return this.#versions.get(uri) ?? 0;
  }

  onChange(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

export class Project extends Adaptable {
  #resources = new Map();

  constructor(workspace, options) {
    super("project", `project://${options.name}`, workspace, workspace.registry);
    this.workspace = workspace;
    this.name = options.name;
    this.options = options;
  }

  resource(path) {
    if (!this.#resources.has(path)) this.#resources.set(path, new Resource(this, path));
    return this.#resources.get(path);
  }
}

export class Resource extends Adaptable {
  #memo = new Map();

  constructor(project, path) {
    super("resource", `resource://${project.name}/${path}`, project, project.registry);
    this.project = project;
    this.workspace = project.workspace;
    this.path = path;
    this.mime = MIME[path.split(".").pop()] ?? "application/octet-stream";
  }

  get version() {
    return this.workspace.version(this.uri);
  }

  changed() {
    this.workspace.changed(this.uri);
  }

  /** A value derived from this resource, recomputed when the resource changes. */
  memo(key, compute) {
    const hit = this.#memo.get(key);
    if (hit && hit.version === this.version) return hit.value;
    const value = compute();
    this.#memo.set(key, { version: this.version, value });
    return value;
  }

  view(name, params = {}) {
    return new ResourceView(this, name, params);
  }
}

/** An address for one adapter of a resource, with parameters. Not a fourth adapter level. */
export class ResourceView {
  constructor(resource, name, params) {
    this.resource = resource;
    this.name = name;
    this.params = params;
    const query = new URLSearchParams(params).toString();
    this.uri = `resource+${name}://${resource.project.name}/${resource.path}${query ? `?${query}` : ""}`;
  }

  async open() {
    const provider = this.resource.registry.view(this.resource, this.name);
    if (!provider)
      throw new Error(`No view "${this.name}" for ${this.resource.uri} (${this.resource.mime})`);
    return this.resource.require(provider.id).open(this.params);
  }
}
