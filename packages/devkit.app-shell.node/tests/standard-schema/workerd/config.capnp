using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [ (name = "app", worker = .app),
               (name = "disk", disk = (path = "/home/user/statewalker-platform/packages/devkit.app-shell.node/tests/standard-schema/data/workerd", writable = true)),
               (name = "internet", network = (allow = ["public", "private", "local"])) ],
  sockets = [ (name = "http", address = "127.0.0.1:8799", http = (), service = "app") ],
);
const app :Workerd.Worker = (
  modules = [ (name = "worker.js", esModule = embed "worker.js") ],
  compatibilityDate = "2026-11-01",
  durableObjectNamespaces = [ (className = "AppRuntimeDO", uniqueKey = "standard-schema-AppRuntimeDO", enableSql = true), (className = "FragmentDO", uniqueKey = "standard-schema-FragmentDO", enableSql = true), (className = "ProfileDO", uniqueKey = "standard-schema-ProfileDO", enableSql = true) ],
  durableObjectStorage = (localDisk = "disk"),
  bindings = [ (name = "RUNTIME", durableObjectNamespace = "AppRuntimeDO"),
               (name = "FRAGMENT", durableObjectNamespace = "FragmentDO"),
               (name = "PROFILE", durableObjectNamespace = "ProfileDO"),
               (name = "DEBUG_API", text = "1"),
               (name = "AUTH_PUBLIC_KEY", text = "d1be5233dfb76243df21323430a6e93b210c3ff40707e6af59e614f883979033"),
               (name = "AUTH_SECRET_KEY", text = "5adcd694c852476780aa2ec07bfa3afa9ec8cc4a1e0c5f136e09f674aad6a3a9"),
               (name = "AUTH_DEV", text = "1") ],
);
