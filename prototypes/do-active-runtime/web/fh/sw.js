// ServiceWorker of the browser fragment host: routes /fragments/<id>/… to the shard pool.
import { installProjectRouter } from "@statewalker/cellb/tabs";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
installProjectRouter(self, { basePath: "/fh/" });
