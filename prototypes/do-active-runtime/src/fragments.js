// Two tiny fragments. Each has three parts, as in the consolidation note (D3, D5):
// - manifest: what it contributes (commands, adapters, extensions), as data;
// - client:   the in-process part that runs in the active app runtime and builds adapters and command
//             handlers over `call(method, ...args)`, a cloneable call to its fragment instance;
// - Server:   the server half, which runs in the fragment instance (a DO, a facet, or a dynamic
//             Worker's class) over that instance's own SQLite.
// None of it knows how `call` reaches the instance: the host decides (src/host.js).

export const filesFragment = {
  manifest: {
    id: "org.example.files",
    version: "1.0.0",
    commands: ["files.list", "files.read", "files.write"],
    adapters: [{ level: "resource", token: "files/content" }],
    extensions: [{ point: "workspace.views", data: { view: "text", adapter: "files/content" } }],
  },
  client: {
    adapters: {
      "files/content": (resource, call) => ({
        read: () => call("read", resource.project.name, resource.path),
        write: (text) => call("write", resource.project.name, resource.path, text),
      }),
    },
    commands: {
      "files.list": (call, input) => call("list", input.project),
      "files.read": (call, input) => call("read", input.project, input.path),
      "files.write": (call, input) => call("write", input.project, input.path, input.text),
    },
  },
  Server: class FilesServer {
    constructor(sql) {
      this.sql = sql;
      sql.exec("CREATE TABLE IF NOT EXISTS files (project TEXT, path TEXT, text TEXT, PRIMARY KEY (project, path))");
    }
    list(project) {
      return this.sql.exec("SELECT path FROM files WHERE project = ? ORDER BY path", project).toArray().map((r) => r.path);
    }
    read(project, path) {
      return this.sql.exec("SELECT text FROM files WHERE project = ? AND path = ?", project, path).toArray()[0]?.text ?? null;
    }
    write(project, path, text) {
      this.sql.exec(
        "INSERT INTO files (project, path, text) VALUES (?, ?, ?) ON CONFLICT(project, path) DO UPDATE SET text = excluded.text",
        project,
        path,
        text,
      );
      return { bytes: text.length };
    }
  },
};

export const markdownFragment = {
  manifest: {
    id: "org.example.markdown",
    version: "1.0.0",
    requires: ["org.example.files"],
    commands: ["markdown.headings", "markdown.stats"],
    adapters: [{ level: "resource", token: "markdown/view", when: { ext: ".md" } }],
    extensions: [{ point: "workspace.views", data: { view: "markdown", adapter: "markdown/view" } }],
  },
  client: {
    adapters: {
      // Built on the files fragment's adapter, in process: the Markdown fragment never talks to the
      // files fragment's instance. Only cloneable values reach its own instance.
      "markdown/view": (resource, call) => ({
        async read() {
          const text = await (await resource.requireAdapter("files/content")).read();
          return call("parse", resource.uri, text ?? "");
        },
        async write(markdown) {
          await (await resource.requireAdapter("files/content")).write(markdown);
          return call("parse", resource.uri, markdown);
        },
      }),
    },
    commands: {
      "markdown.headings": async (call, input, ws) => {
        const view = await ws.resolve(`resource://${input.project}/${input.path}`).requireAdapter("markdown/view");
        return (await view.read()).headings;
      },
      "markdown.stats": (call) => call("stats"),
    },
  },
  Server: class MarkdownServer {
    constructor(sql) {
      this.sql = sql;
      sql.exec("CREATE TABLE IF NOT EXISTS parses (uri TEXT PRIMARY KEY, n INTEGER)");
    }
    parse(uri, text) {
      this.sql.exec("INSERT INTO parses (uri, n) VALUES (?, 1) ON CONFLICT(uri) DO UPDATE SET n = n + 1", uri);
      const headings = text
        .split("\n")
        .filter((l) => /^#{1,6} /.test(l))
        .map((l) => ({ depth: l.indexOf(" "), text: l.replace(/^#+ /, "") }));
      const html = text
        .split("\n")
        .map((l) => (/^#{1,6} /.test(l) ? `<h${l.indexOf(" ")}>${l.replace(/^#+ /, "")}</h${l.indexOf(" ")}>` : l && `<p>${l}</p>`))
        .join("");
      return { uri, markdown: text, headings, html };
    }
    stats() {
      return this.sql.exec("SELECT uri, n FROM parses ORDER BY uri").toArray();
    }
  },
};

export const FRAGMENTS = {
  [filesFragment.manifest.id]: filesFragment,
  [markdownFragment.manifest.id]: markdownFragment,
};
