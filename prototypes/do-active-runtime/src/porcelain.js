// A minimal Workspace / Project / Resource layer. It knows nothing about Workers, Durable Objects,
// RPC or stubs: it holds adapter factories by level, commands and extension contributions, and the
// host (src/host.js) fills them. This mirrors the walkthrough's layer 1 (workspace.core), cut to
// what the prototype needs.

export function createRegistry() {
  const factories = { workspace: [], project: [], resource: [] };
  const commands = new Map();
  const extensions = new Map();
  return {
    factories,
    commands,
    extensions,
    /** factory: { token, when?(handle) → bool, create(handle) → adapter | Promise<adapter> } */
    registerAdapter(level, factory) {
      factories[level].push(factory);
      return () => factories[level].splice(factories[level].indexOf(factory), 1);
    },
    registerCommand(id, handler) {
      commands.set(id, handler);
      return () => commands.delete(id);
    },
    contribute(point, data) {
      if (!extensions.has(point)) extensions.set(point, []);
      extensions.get(point).push(data);
    },
  };
}

class Adaptable {
  #cache = new Map();
  constructor(level, registry) {
    this.level = level;
    this.registry = registry;
  }
  async getAdapter(token) {
    if (this.#cache.has(token)) return this.#cache.get(token);
    for (const f of this.registry.factories[this.level]) {
      if (f.token !== token) continue;
      if (f.when && !f.when(this)) continue;
      const adapter = await f.create(this);
      if (adapter) {
        this.#cache.set(token, adapter);
        return adapter;
      }
    }
    return undefined;
  }
  async requireAdapter(token) {
    const a = await this.getAdapter(token);
    if (!a) throw new Error(`No adapter ${token} on ${this.uri}`);
    return a;
  }
  listAdapters() {
    return this.registry.factories[this.level].filter((f) => !f.when || f.when(this)).map((f) => f.token);
  }
}

export class Workspace extends Adaptable {
  constructor({ uri, registry, projects }) {
    super("workspace", registry);
    this.uri = uri;
    this.projects = new Map(projects.map((p) => [p.name, new Project(this, p)]));
  }
  getProject(name) {
    return this.projects.get(name);
  }
  /** resource://<project>/<path>  or  resource+<view>://<project>/<path> */
  resolve(uri) {
    const m = /^resource(?:\+([a-z]+))?:\/\/([^/]+)\/(.+)$/.exec(uri);
    if (!m) return undefined;
    const resource = this.getProject(m[2])?.getResource(m[3]);
    return m[1] ? resource?.view(m[1]) : resource;
  }
  async execute(commandId, input) {
    const handler = this.registry.commands.get(commandId);
    if (!handler) throw new Error(`No command ${commandId}`);
    return handler(input, this);
  }
  describe() {
    return {
      uri: this.uri,
      commands: [...this.registry.commands.keys()].sort(),
      extensions: Object.fromEntries(this.registry.extensions),
      adapters: {
        workspace: this.registry.factories.workspace.map((f) => f.token),
        project: this.registry.factories.project.map((f) => f.token),
        resource: this.registry.factories.resource.map((f) => f.token),
      },
    };
  }
}

export class Project extends Adaptable {
  #resources = new Map();
  constructor(workspace, record) {
    super("project", workspace.registry);
    this.workspace = workspace;
    this.name = record.name;
    this.uri = `project://${record.name}`;
  }
  getResource(path) {
    if (!this.#resources.has(path)) this.#resources.set(path, new Resource(this, path));
    return this.#resources.get(path);
  }
}

export class Resource extends Adaptable {
  constructor(project, path) {
    super("resource", project.registry);
    this.project = project;
    this.path = path;
    this.uri = `resource://${project.name}/${path}`;
  }
  view(name) {
    return { uri: `resource+${name}://${this.project.name}/${this.path}`, resource: this, name };
  }
}
