// The remote the code studio's scenario pushes to: the git CLI's own `git http-backend` (CGI)
// behind a Node HTTP server on the loopback, serving the bare repositories under `root` (as
// fragments/org.statewalker.git/tests/http-backend.ts, without a token). It answers CORS, so a
// runtime in a tab (the browser host, its worker on the page's origin) reaches it as a git host
// that allows browsers does; GitHub's own smart HTTP does not (statewalker-platform#392).

import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, content-encoding, git-protocol",
  "access-control-expose-headers": "content-type",
};

export async function serveGit(root: string, { token }: { token?: string } = {}) {
  const server: Server = createServer((req, res) => {
    for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (token) {
      const auth = req.headers.authorization ?? "";
      const basic = /^Basic (.+)$/.exec(auth)?.[1];
      const given = basic
        ? Buffer.from(basic, "base64").toString().split(":").slice(1).join(":")
        : /^Bearer (.+)$/.exec(auth)?.[1];
      if (given !== token) {
        res.writeHead(401, { "www-authenticate": 'Basic realm="git"' });
        res.end();
        return;
      }
    }
    const url = new URL(req.url ?? "/", "http://local");
    const cgi = spawn("git", ["http-backend"], {
      env: {
        PATH: process.env.PATH ?? "",
        GIT_PROJECT_ROOT: root,
        GIT_HTTP_EXPORT_ALL: "1",
        GIT_CONFIG_NOSYSTEM: "1",
        HOME: root,
        REQUEST_METHOD: req.method ?? "GET",
        PATH_INFO: decodeURIComponent(url.pathname),
        QUERY_STRING: url.search.slice(1),
        CONTENT_TYPE: req.headers["content-type"] ?? "",
        CONTENT_LENGTH: req.headers["content-length"] ?? "",
        HTTP_CONTENT_ENCODING: req.headers["content-encoding"] ?? "",
        GIT_PROTOCOL: String(req.headers["git-protocol"] ?? ""),
        REMOTE_USER: "tester",
        REMOTE_ADDR: "127.0.0.1",
      },
    });
    req.pipe(cgi.stdin);
    let head = Buffer.alloc(0);
    let headed = false;
    cgi.stdout.on("data", (chunk: Buffer) => {
      if (headed) {
        res.write(chunk);
        return;
      }
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf("\r\n\r\n");
      if (end < 0) return;
      headed = true;
      let status = 200;
      for (const line of head.subarray(0, end).toString().split("\r\n")) {
        const [k, ...v] = line.split(":");
        const value = v.join(":").trim();
        if (!k) continue;
        if (k.toLowerCase() === "status") status = Number.parseInt(value, 10);
        else res.setHeader(k, value);
      }
      res.writeHead(status);
      res.write(head.subarray(end + 4));
    });
    cgi.stdout.on("end", () => res.end());
    cgi.on("error", () => res.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: (repo: string) => `http://127.0.0.1:${port}/${repo}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
