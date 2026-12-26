using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "main", worker = .main),
    (name = "disk", disk = (path = "../.workerd/probe", writable = true)),
  ],
  sockets = [ (name = "http", address = "127.0.0.1:8801", http = (), service = "main") ],
);
const main :Workerd.Worker = (
  modules = [ (name = "probe-supervisor.js", esModule = embed "probe-supervisor.js") ],
  compatibilityDate = "2026-11-01",
  compatibilityFlags = ["nodejs_compat"],
  durableObjectNamespaces = [
    (className = "Supervisor", uniqueKey = "probe-Supervisor", enableSql = true),
    (className = "Other", uniqueKey = "probe-Other", enableSql = true),
  ],
  durableObjectStorage = (localDisk = "disk"),
  bindings = [
    (name = "SUPERVISOR", durableObjectNamespace = "Supervisor"),
    (name = "OTHER", durableObjectNamespace = "Other"),
    (name = "LOADER", workerLoader = ()),
  ],
);
