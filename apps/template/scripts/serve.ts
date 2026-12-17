// The template's page for a person: `node scripts/serve.ts [node|browser] [port]`.
//   node     the app runtime in this process (core.host.node), its objects kept in data/serve-node
//            (a restart keeps them); the page reaches it through /api and /ws
//   browser  only the files: the tab runs the app runtime itself (CellB, ?host=browser)

import { mkdirSync } from "node:fs";
import { fileDoStorages, servePage } from "@statewalker/devkit.app-shell.node";
import { catalog } from "../catalog.ts";
import { buildWeb, buildWorkerd, root } from "./build.ts";

const kind = process.argv[2] ?? "node";
const port = Number(process.argv[3] ?? 8080);
await buildWeb();
if (kind === "node") {
  await import("@statewalker/core.host.node/backends");
  const { localHost } = await import("@statewalker/core.host.node");
  mkdirSync(`${root}data`, { recursive: true });
  const h = localHost(catalog, { storage: fileDoStorages(`${root}data/serve-node`) });
  await servePage({
    root,
    port,
    fetch: h.fetch,
    connect: async (name, kind, token) => {
      const p = (await h.connectWith(token, name, kind)) as MessagePort;
      return { port: p, close: () => p.close() };
    },
  });
} else {
  await buildWorkerd();
  await servePage({ root, port });
}
console.log(`http://127.0.0.1:${port}/${kind === "browser" ? "?host=browser" : ""}`);
