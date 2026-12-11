// A shard worker of the browser fragment host: holds every fragment's objects (OPFS pools).
import { serveFragmentShard } from "@statewalker/cellb/browser";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
serveFragmentShard({ sqlite3: () => sqlite3InitModule(), isolateScript: new URL("/isolate-worker.js", self.location.origin) });
