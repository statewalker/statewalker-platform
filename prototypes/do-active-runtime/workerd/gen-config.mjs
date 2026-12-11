// Writes workerd/config.capnp: three Workers in one workerd process, all from dist/worker.js.
//   app       the configuration's Worker: RuntimeConfig, and for the "stub" placement the fragment
//             instance classes too; facets and a Worker Loader for variant C
//   files     the files fragment's own Worker: FilesInstance behind FragmentApi
//   markdown  the markdown fragment's own Worker
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const data = resolve(process.argv[2] ?? "data/workerd");
const port = process.argv[3] ?? "8787";
const flags = (process.env.FLAGS ?? "").split(",").filter(Boolean).map((f) => `"${f}"`).join(", ");
mkdirSync(data, { recursive: true });
const worker = (name, namespaces, bindings) => `
const ${name}Worker :Workerd.Worker = (
  modules = [ (name = "worker.js", esModule = embed "../dist/worker.js") ],
  compatibilityDate = "2026-11-01",
  compatibilityFlags = [${flags}],
  durableObjectNamespaces = [ ${namespaces.map(([cls, key]) => `(className = "${cls}", uniqueKey = "${key}", enableSql = true)`).join(", ")} ],
  durableObjectStorage = (localDisk = "disk"),
  bindings = [ ${bindings.join(", ")} ],
);`;
writeFileSync("workerd/config.capnp", `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "app", worker = .appWorker),
    (name = "files", worker = .filesWorker),
    (name = "markdown", worker = .markdownWorker),
    (name = "disk", disk = (path = "${data}", writable = true)),
  ],
  sockets = [ (name = "http", address = "127.0.0.1:${port}", http = (), service = "app") ],
);
${worker("app", [["RuntimeConfig", "app-RuntimeConfig"], ["FilesInstance", "app-FilesInstance"], ["MarkdownInstance", "app-MarkdownInstance"]], [
  `(name = "CONFIG", durableObjectNamespace = "RuntimeConfig")`,
  `(name = "FILES", durableObjectNamespace = "FilesInstance")`,
  `(name = "MARKDOWN", durableObjectNamespace = "MarkdownInstance")`,
  `(name = "FILES_SVC", service = (name = "files", entrypoint = "FragmentApi"))`,
  `(name = "MARKDOWN_SVC", service = (name = "markdown", entrypoint = "FragmentApi"))`,
  `(name = "LOADER", workerLoader = ())`,
])}
${worker("files", [["FilesInstance", "files-FilesInstance"]], [`(name = "INSTANCE", durableObjectNamespace = "FilesInstance")`])}
${worker("markdown", [["MarkdownInstance", "markdown-MarkdownInstance"]], [`(name = "INSTANCE", durableObjectNamespace = "MarkdownInstance")`])}
`);
console.log("workerd/config.capnp ->", data, "port", port);
