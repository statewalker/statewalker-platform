// The build's bundler for the scenarios on every host (statewalker/statewalker-root#790): the test
// runner's native esbuild (`nodeBundler`) behind a local HTTP endpoint, which the instance's
// `httpBundler` (fragment.ts) posts a bundle's input to, as statewalker-fsm's own workerd suite
// reaches Node's esbuild through a service binding. It answers any origin: the browser host's
// page is served from another port.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { nodeBundler } from "@statewalker/fsm.process/node";

export interface BundlerServer {
  /** Where to post a bundle's input (`http://127.0.0.1:<port>/`). */
  url: string;
  close(): Promise<void>;
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
};

/** Serves the native esbuild bundler on 127.0.0.1 (any free port unless `port`). */
export async function serveBundler(port = 0): Promise<BundlerServer> {
  const bundler = nodeBundler();
  const server = createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, CORS).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    try {
      const code = await bundler(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      res.writeHead(200, { ...CORS, "content-type": "text/javascript" }).end(code);
    } catch (error) {
      const { message, problems } = error as { message?: string; problems?: unknown };
      res
        .writeHead(422, { ...CORS, "content-type": "application/json" })
        .end(JSON.stringify({ message: message ?? String(error), problems }));
    }
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const { port: bound } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${bound}/`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((e) => (e ? reject(e) : resolve()));
      }),
  };
}
